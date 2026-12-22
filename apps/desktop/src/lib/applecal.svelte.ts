// Headstart, a study companion that helps you get started, stay focused and keep going.
// Copyright (C) 2026  ChonkieMonkie
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

// Two-way sync with Apple Calendar on macOS. Every planned session becomes an
// event in the user's chosen calendar (by default a new "Headstart" calendar
// in iCloud, so it shows on the phone too). Moving or deleting the event in
// Calendar moves or cancels the session here. A calendar that is gone, or
// several events gone at once, never cancels anything by itself: sync pauses,
// or asks first. Other chosen calendars show as busy time. Which session belongs to which event is stored on this device
// only, never in the event log.
//
// Sessions done without a plan always show in Headstart's own calendar. They
// are only added to Apple Calendar when the user turns that on, and only one
// way: Headstart writes them, and deleting one in Calendar is left alone.

import {
  blockKey,
  blockSlots,
  cancelPlan,
  fitSessions,
  type LoggedBlock,
  loggedBlocks,
  movePlan,
  type Plan,
  planSession,
  presetFor,
  sessionTimes,
  updatePlan,
} from "@headstart/core";
import { getVersion } from "@tauri-apps/api/app";
import { untrack } from "svelte";
import type { Calendars } from "./calendars.svelte.ts";
import { clockTime } from "./format.ts";
import { type AppleCalendarInfo, type AppleEvent, appleCalendar } from "./shell.ts";
import type { Study } from "./study.svelte.ts";
import { inTauri } from "./tauri.ts";

const KEY = "headstart.apple";
const LOG_KEY = "headstart.apple.log";
const LOG_SIZE = 40;
/** A linked event must be missing this many syncs in a row before its session is cancelled. */
const GONE_AFTER = 2;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NEW_CALENDAR = "Headstart";
const SYNC_DELAY_MS = 1500;
const CHECK_MS = 5 * MINUTE;

interface Link {
  eventId: string;
  start: number;
  end: number;
  title: string;
  notes: string;
}

interface Saved {
  enabled: boolean;
  calendarId: string | null;
  twoWay: boolean;
  busyIds: string[];
  links: Record<string, Link>;
  /** Syncs in a row that a linked event could not be found, per plan. */
  missing: Record<string, number>;
  /** Add sessions done without a plan to Calendar too, once they have ended. */
  logDone: boolean;
  /** When `logDone` was turned on: only sessions that ended after it are added. */
  logSince: number | null;
  /**
   * Logged block (by its first session) → its event. Null once the event was
   * deleted in Calendar, so it is not made again.
   */
  logged: Record<string, Link | null>;
}

const EMPTY: Saved = {
  enabled: false,
  calendarId: null,
  twoWay: true,
  busyIds: [],
  links: {},
  missing: {},
  logDone: false,
  logSince: null,
  logged: {},
};

function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Saved>) } : { ...EMPTY };
  } catch {
    return { ...EMPTY };
  }
}

/** A planned block whose event is gone from Calendar, waiting for the user's answer. */
export interface GoneBlock {
  key: string;
  title: string;
  start: number;
}

const second = (ms: number) => Math.round(ms / 1000) * 1000;

/** The calendar the sessions go to no longer exists, or its account is signed out. */
class CalendarGone extends Error {
  override message =
    "Sync is paused: the calendar for your sessions is gone from Apple Calendar. Your plan is safe. Pick a calendar in Settings to start again.";
}

/** The app version that last ran on this computer (localStorage). */
const VERSION_KEY = "headstart.appVersion";

export class AppleSync {
  /** Only in the installed app on a Mac. */
  readonly available = inTauri && /Mac/.test(navigator.userAgent);
  status = $state("unknown");
  calendars = $state<AppleCalendarInfo[]>([]);
  saved = $state<Saved>(load());
  lastSync = $state<number | null>(null);
  error = $state<string | null>(null);
  /** The app was updated since it last ran, so a lost permission is most likely from the update. */
  updated = $state(false);
  /**
   * Blocks whose events disappeared together. One deleted event cancels its
   * session; several at once are as likely a calendar that was cleared or is
   * still loading, so the user is asked.
   */
  gone = $state<GoneBlock[]>([]);
  /** The calendar for sessions no longer exists: nothing syncs until one is picked. */
  calendarGone = $state(false);
  #busy: AppleEvent[] = [];
  #busyKey = "";
  #running = false;
  #again = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #stop: (() => void)[] = [];

  constructor(
    private study: Study,
    private calendarsStore: Calendars,
  ) {}

  get on(): boolean {
    return this.available && this.saved.enabled && this.status === "granted";
  }

  /**
   * Sync was on, but macOS no longer gives access: most often after an update,
   * which resets the permission. Today then asks once with a card.
   */
  get accessLost(): boolean {
    return (
      this.available && this.saved.enabled && this.status !== "granted" && this.status !== "unknown"
    );
  }

  get calendarName(): string {
    const cal = this.calendars.find((c) => c.id === this.saved.calendarId);
    return cal ? `${cal.title}${cal.icloud ? " (iCloud)" : ""}` : NEW_CALENDAR;
  }

  /** "Adds to Calendar: Headstart (iCloud)" for the plan editor, or null when off. */
  get note(): string | null {
    return this.on ? `Adds to Calendar: ${this.calendarName}` : null;
  }

  /** Whether a block is in Apple Calendar: a planned one by its key, a logged one as "logged:<key>". */
  synced(key: string): boolean {
    if (!this.on) return false;
    if (key.startsWith("logged:")) return Boolean(this.saved.logged[key.slice("logged:".length)]);
    return key in this.saved.links;
  }

  /** Turns adding sessions done without a plan on or off. Events already added stay. */
  setLogDone(on: boolean): void {
    this.#save({ logDone: on, logSince: on ? Date.now() : null });
    if (on) this.schedule();
  }

  async start(): Promise<void> {
    if (!this.available) return;
    this.calendarsStore.setAppleSource((from, to) => this.#busyBetween(from, to));
    try {
      this.status = await appleCalendar.status();
      if (this.status === "granted") this.calendars = await appleCalendar.list();
    } catch (error) {
      this.error = String(error);
    }
    await this.#noteVersion();
    this.#stop.push(appleCalendar.onChange(() => this.schedule()));
    const interval = setInterval(() => this.schedule(), CHECK_MS);
    this.#stop.push(() => clearInterval(interval));
    // Sync shortly after any change to the plan. Only the log version is
    // tracked: the sync saving its own state must not start another sync
    // (that made it loop every couple of seconds).
    this.#stop.push(
      $effect.root(() => {
        $effect(() => {
          this.study.version;
          untrack(() => this.schedule());
        });
      }),
    );
  }

  /** Remembers the app version, to tell whether the app was updated since it last ran. */
  async #noteVersion(): Promise<void> {
    try {
      const version = await getVersion();
      const before = localStorage.getItem(VERSION_KEY);
      this.updated = before !== null && before !== version;
      localStorage.setItem(VERSION_KEY, version);
    } catch {
      // without a version the card just leaves out "updated"
    }
  }

  stop(): void {
    for (const stop of this.#stop) stop();
    this.#stop = [];
    clearTimeout(this.#timer);
  }

  /** Asks for access, picks or makes the calendar for sessions, and syncs. */
  async connect(): Promise<string | null> {
    try {
      if (this.status !== "granted") {
        const granted = await appleCalendar.request();
        this.status = await appleCalendar.status();
        if (!granted || this.status !== "granted") {
          return "Headstart has no access to your calendars. You can allow it in System Settings, Privacy & Security, Calendars.";
        }
      }
      this.calendars = await appleCalendar.list();
      let calendarId = this.saved.calendarId;
      if (!calendarId || !this.calendars.some((c) => c.id === calendarId && c.writable)) {
        const existing = this.calendars.find((c) => c.title === NEW_CALENDAR && c.writable);
        calendarId = existing?.id ?? (await appleCalendar.create(NEW_CALENDAR));
        this.calendars = await appleCalendar.list();
      }
      this.#save({ enabled: true, calendarId });
      this.error = null;
      await this.sync();
      return null;
    } catch (error) {
      return String(error);
    }
  }

  /** Stops syncing. Events already in Calendar stay there. */
  disconnect(): void {
    this.#save({ enabled: false, links: {}, missing: {}, logged: {} });
    this.gone = [];
    this.calendarGone = false;
    this.error = null;
    this.#busy = [];
    this.calendarsStore.setAppleSource((from, to) => this.#busyBetween(from, to));
  }

  async setCalendar(id: string): Promise<string | null> {
    try {
      const calendarId = id === "new" ? await appleCalendar.create(NEW_CALENDAR) : id;
      this.calendars = await appleCalendar.list();
      // Sessions move with the choice: the old events are removed, new ones made.
      for (const link of Object.values(this.saved.links))
        await appleCalendar.delete(link.eventId).catch(() => {});
      this.#save({
        calendarId,
        links: {},
        missing: {},
        logged: {},
        busyIds: this.saved.busyIds.filter((b) => b !== calendarId),
      });
      this.gone = [];
      await this.sync();
      return null;
    } catch (error) {
      return String(error);
    }
  }

  setTwoWay(on: boolean): void {
    this.#save({ twoWay: on });
  }

  toggleBusy(id: string): void {
    const busyIds = this.saved.busyIds.includes(id)
      ? this.saved.busyIds.filter((b) => b !== id)
      : [...this.saved.busyIds, id];
    this.#save({ busyIds });
    this.schedule();
  }

  /** "Cancel them": the sessions whose events are gone from Calendar are cancelled here too. */
  async cancelGone(): Promise<void> {
    const keys = new Set(this.gone.map((g) => g.key));
    this.gone = [];
    const plans = [...(this.study.state?.plans.values() ?? [])].filter(
      (p) => keys.has(blockKey(p)) && !p.cancelled && p.sessionId === null,
    );
    for (const p of plans) await this.study.run((s) => cancelPlan(s, p.id));
    this.#forgetLinks(keys);
    await this.sync();
  }

  /** "Put them back": the sessions stay planned and get new events. */
  async restoreGone(): Promise<void> {
    const keys = new Set(this.gone.map((g) => g.key));
    this.gone = [];
    this.#forgetLinks(keys);
    await this.sync();
  }

  #forgetLinks(keys: ReadonlySet<string>): void {
    const keep = <T>(record: Record<string, T>) =>
      Object.fromEntries(Object.entries(record).filter(([key]) => !keys.has(key)));
    this.#save({ links: keep(this.saved.links), missing: keep(this.saved.missing) });
  }

  schedule(): void {
    if (!untrack(() => this.on)) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.sync(), SYNC_DELAY_MS);
  }

  /** One pass both ways. Safe to call often; overlapping calls run once more after. */
  async sync(): Promise<void> {
    if (!this.on || !this.saved.calendarId) return;
    if (this.#running) {
      this.#again = true;
      return;
    }
    this.#running = true;
    try {
      await this.#syncOnce(this.saved.calendarId);
      this.lastSync = Date.now();
      this.calendarGone = false;
      this.error = null;
    } catch (error) {
      this.calendarGone = error instanceof CalendarGone;
      this.error = error instanceof CalendarGone ? error.message : String(error);
      this.#log({ error: this.error });
    } finally {
      this.#running = false;
      if (this.#again) {
        this.#again = false;
        this.schedule();
      }
    }
  }

  async #syncOnce(calendarId: string): Promise<void> {
    const state = this.study.state;
    if (!state) return;
    // Without its calendar every event looks deleted, so nothing is synced
    // until the calendar is back or another one is picked.
    this.calendars = await appleCalendar.list();
    if (!this.calendars.some((c) => c.id === calendarId)) {
      this.gone = [];
      throw new CalendarGone();
    }
    const now = Date.now();
    const from = now - 2 * DAY;
    const to = now + 90 * DAY;

    const busyIds = this.saved.busyIds.filter((id) => id !== calendarId);
    const busyKey = busyIds.join(",");
    const busy = busyIds.length > 0 ? await appleCalendar.events(busyIds, now - 14 * DAY, to) : [];
    // An empty answer for the same calendars that just had events is most likely
    // a hiccup in Calendar: keep what was there and look again next time.
    const hiccup = busy.length === 0 && this.#busy.length > 0 && busyKey === this.#busyKey;
    if (!hiccup) {
      this.#busy = busy;
      this.#busyKey = busyKey;
      this.calendarsStore.setAppleSource((a, b) => this.#busyBetween(a, b));
    }

    const own = await appleCalendar.events([calendarId], from - DAY, to + DAY);
    const events = new Map(
      own.map((e) => [e.id, { ...e, start: second(e.start), end: second(e.end) }]),
    );
    const links = { ...this.saved.links };
    const missing: Record<string, number> = {};
    const log = {
      busy: busy.length,
      own: own.length,
      created: 0,
      updated: 0,
      moved: 0,
      cancelled: 0,
      relinked: 0,
      logged: 0,
    };
    const gone: { key: string; group: Plan[]; title: string }[] = [];
    // One event per block (a session on its own is a block of one), from its
    // first session to the end of its last. Only sessions still to come count.
    const groups = new Map<string, Plan[]>();
    for (const p of state.plans.values()) {
      if (p.cancelled || p.sessionId !== null) continue;
      if (p.startAt + p.minutes * MINUTE < from || p.startAt >= to) continue;
      groups.set(blockKey(p), [...(groups.get(blockKey(p)) ?? []), p]);
    }
    for (const list of groups.values()) list.sort((x, y) => x.startAt - y.startAt);
    // Events of sessions done without a plan are never taken for planned ones.
    const linked = new Set([
      ...Object.values(links).map((l) => l.eventId),
      ...Object.values(this.saved.logged).flatMap((l) => (l ? [l.eventId] : [])),
    ]);

    for (const [key, group] of groups) {
      const want = this.#desired(group);
      let link = links[key];
      let event = link ? events.get(link.eventId) : undefined;
      if (link && !event) {
        // Calendar can give an event a new id when it syncs with iCloud, so look
        // it up by id, then by title and time, before calling it gone.
        const old = link;
        let byId: AppleEvent | null;
        try {
          byId = await appleCalendar.get(old.eventId);
        } catch {
          // Calendar did not answer, which is not the same as deleted.
          continue;
        }
        const found =
          byId ??
          [...events.values()].find(
            (e) =>
              !linked.has(e.id) &&
              e.title === old.title &&
              e.start === old.start &&
              e.end === old.end,
          );
        if (found) {
          event = { ...found, start: second(found.start), end: second(found.end) };
          link = { ...old, eventId: found.id };
          links[key] = link;
          linked.add(found.id);
          log.relinked += 1;
        } else {
          // Deleted in Calendar. Only once it has been missing a few syncs in a
          // row is the block cancelled here (or put back, when sync is one-way).
          const count = (this.saved.missing[key] ?? 0) + 1;
          if (count < GONE_AFTER) {
            missing[key] = count;
            continue;
          }
          if (this.saved.twoWay) {
            missing[key] = count;
            gone.push({ key, group, title: old.title });
            continue;
          }
          delete links[key];
          link = undefined;
        }
      }
      if (link && event) {
        const calendarMoved = event.start !== link.start || event.end !== link.end;
        if (calendarMoved && this.saved.twoWay) {
          await this.#applyFromCalendar(group, event);
          links[key] = { ...want, eventId: event.id, start: event.start, end: event.end };
          log.moved += 1;
          continue;
        }
        if (
          want.start !== link.start ||
          want.end !== link.end ||
          want.title !== link.title ||
          want.notes !== link.notes
        ) {
          const id = await appleCalendar.save({ id: event.id, calendarId, ...want });
          links[key] = { ...want, eventId: id };
          log.updated += 1;
        }
        continue;
      }
      // Not linked yet: find a lost link by time and title before making a new event.
      const match = [...events.values()].find(
        (e) => !linked.has(e.id) && e.start === want.start && e.title === want.title,
      );
      const id = match?.id ?? (await appleCalendar.save({ id: null, calendarId, ...want }));
      if (!match) log.created += 1;
      links[key] = { ...want, eventId: id };
      linked.add(id);
    }

    // One event deleted in Calendar cancels its session. When others are
    // missing too, all of them wait for the user's answer, with their links kept.
    const [only] = gone;
    const asked = this.gone.some((g) => g.key === only?.key);
    if (only && !asked && Object.keys(missing).length === 1) {
      for (const p of only.group) await this.study.run((s) => cancelPlan(s, p.id));
      delete links[only.key];
      delete missing[only.key];
      log.cancelled += 1;
    } else {
      this.gone = gone.map(({ key, group, title }) => ({
        key,
        title,
        start: group[0]?.startAt ?? 0,
      }));
    }

    // Blocks that are no longer planned: a cancelled one leaves Calendar, one
    // that has started stays there as a record.
    for (const [key, link] of Object.entries(links)) {
      if (groups.has(key)) continue;
      const any = [...state.plans.values()].filter((p) => blockKey(p) === key);
      if (any.length === 0 || any.every((p) => p.cancelled)) {
        await appleCalendar.delete(link.eventId).catch(() => {});
      } else {
        // A session done at another time than planned: once it has ended, its
        // event moves to when it really happened, as in the week plan.
        const started = any.filter((p) => !p.cancelled);
        const single = started.length === 1 ? started[0] : undefined;
        const times = single ? sessionTimes(state, single, now) : null;
        if (single && times) {
          if (!single.sessionId || !state.sessions.has(single.sessionId)) continue;
          const { eventId, ...rest } = link;
          await appleCalendar
            .save({
              id: eventId,
              calendarId,
              ...rest,
              start: second(times.start),
              end: second(times.end),
            })
            .catch(() => {});
        }
      }
      delete links[key];
    }
    const logged = await this.#syncLogged(calendarId, events, linked, now, log);

    // Save only real changes, so a quiet sync writes nothing.
    const changed =
      JSON.stringify(links) !== JSON.stringify(this.saved.links) ||
      JSON.stringify(missing) !== JSON.stringify(this.saved.missing) ||
      JSON.stringify(logged) !== JSON.stringify(this.saved.logged);
    if (changed) this.#save({ links, missing, logged });
    this.#log({ ...log, hiccup });
  }

  /**
   * Sessions done without a plan, when the user asked for them in Calendar:
   * one event per block, made once it has ended and updated if a session is
   * added to it. One way only: an event deleted in Calendar is not made again.
   */
  async #syncLogged(
    calendarId: string,
    events: Map<string, AppleEvent>,
    linked: Set<string>,
    now: number,
    log: Record<string, number>,
  ): Promise<Record<string, Link | null>> {
    const logged = { ...this.saved.logged };
    const since = this.saved.logSince;
    const state = this.study.state;
    if (!this.saved.logDone || since === null || !state) return logged;
    // Only blocks whose last session ended after the setting was turned on.
    const blocks = loggedBlocks(state, since, now).filter((b) => b.end >= since && b.end <= now);
    for (const block of blocks) {
      const want = this.#desiredLogged(block);
      const link = logged[block.key];
      if (link === null) continue;
      if (!link) {
        const id = await appleCalendar.save({ id: null, calendarId, ...want });
        logged[block.key] = { ...want, eventId: id };
        linked.add(id);
        log.logged = (log.logged ?? 0) + 1;
        continue;
      }
      linked.add(link.eventId);
      if (want.end === link.end && want.title === link.title && want.notes === link.notes) continue;
      // The block grew: update its event, unless the user deleted it.
      const event =
        events.get(link.eventId) ?? (await appleCalendar.get(link.eventId).catch(() => null));
      if (!event) {
        logged[block.key] = null;
        continue;
      }
      const id = await appleCalendar.save({ id: event.id, calendarId, ...want });
      logged[block.key] = { ...want, eventId: id };
    }
    return logged;
  }

  /** The event for a block of sessions done without a plan. */
  #desiredLogged(block: LoggedBlock): Omit<Link, "eventId"> {
    const course = block.course;
    const task = block.task;
    const title =
      course && task
        ? `${course.name} · ${task.title}`
        : (course?.name ?? task?.title ?? "Study session");
    const n = block.sessions.length;
    const notes = [
      n > 1
        ? `${n} sessions, ${block.focusMinutes} minutes of focus.`
        : `${block.focusMinutes} minutes of focus.`,
      "Studied in Headstart.",
    ].join("\n\n");
    return { title, notes, start: second(block.start), end: second(block.end) };
  }

  /** A short record of recent syncs on this device, to find out what went wrong. */
  #log(entry: Record<string, number | boolean | string>): void {
    try {
      const old = JSON.parse(localStorage.getItem(LOG_KEY) ?? "[]") as unknown[];
      const next = [...old.slice(-(LOG_SIZE - 1)), { at: new Date().toISOString(), ...entry }];
      localStorage.setItem(LOG_KEY, JSON.stringify(next));
    } catch {
      // The log is only a help.
    }
  }

  /** The event a block should be: title, notes and time. */
  #desired(group: Plan[]): Omit<Link, "eventId"> {
    const first = group[0] as Plan;
    const last = group[group.length - 1] ?? first;
    const course = this.study.course(first.courseId);
    const task = this.study.task(first.taskId);
    const title =
      course && task
        ? `${course.name} · ${task.title}`
        : (course?.name ?? task?.title ?? "Study session");
    const todos = group
      .flatMap((p) => this.study.planning.todosForPlan(p.id))
      .map((t) => `• ${t.text}`);
    const sessions =
      group.length > 1
        ? `${group.length} × ${first.minutes} min with breaks: ${group.map((p) => clockTime(p.startAt)).join(", ")}`
        : "";
    const lines = [
      first.ifThen ?? "",
      sessions,
      todos.length > 0
        ? `To-dos:\n${todos.join("\n")}`
        : task?.nextStep
          ? `Next step: ${task.nextStep}`
          : "",
      "Planned in Headstart.",
    ].filter(Boolean);
    return {
      title,
      notes: lines.join("\n\n"),
      start: first.startAt,
      end: last.startAt + last.minutes * MINUTE,
    };
  }

  /**
   * The event was moved or resized in Calendar. Moving shifts every session of
   * the block; a new length changes how many sessions fit (or, for a single
   * session, its length).
   */
  async #applyFromCalendar(group: Plan[], event: AppleEvent): Promise<void> {
    const first = group[0] as Plan;
    const delta = event.start - first.startAt;
    if (delta !== 0) {
      for (const p of group)
        await this.study.run((s) => movePlan(s, p.id, new Date(p.startAt + delta)));
    }
    const total = Math.round((event.end - event.start) / MINUTE);
    if (group.length === 1 && first.blockId === null) {
      if (total !== first.minutes && total >= 1 && total <= 240) {
        await this.study.run((s) => updatePlan(s, first.id, { minutes: total }));
      }
      return;
    }
    const preset = presetFor(first.minutes);
    const count = Math.max(1, fitSessions(total, first.minutes, preset).count);
    if (count < group.length) {
      for (const p of group.slice(count)) await this.study.run((s) => cancelPlan(s, p.id));
    } else if (count > group.length) {
      const blockId = first.blockId ?? this.study.newId();
      const slots = blockSlots(event.start, count, first.minutes, preset);
      for (const slot of slots.slice(group.length)) {
        await this.study.run((s) =>
          planSession(s, {
            planId: this.study.newId(),
            startAt: new Date(slot.startAt),
            minutes: first.minutes,
            ...(first.taskId
              ? { taskId: first.taskId }
              : first.courseId
                ? { courseId: first.courseId }
                : {}),
            ...(first.ifThen ? { ifThen: first.ifThen } : {}),
            blockId,
          }),
        );
      }
    }
  }

  #busyBetween(from: number, to: number) {
    if (!this.on) return [];
    const names = new Map(this.calendars.map((c) => [c.id, c.title]));
    return this.#busy
      .filter((e) => e.end > from && e.start < to)
      .map((e) => ({
        id: `apple:${e.id}:${e.start}`,
        title: e.title,
        location: e.location,
        start: e.start,
        end: e.end,
        allDay: e.allDay,
        sourceId: e.calendarId,
        sourceName: names.get(e.calendarId) ?? "Calendar",
        kind: "apple" as const,
      }));
  }

  #save(change: Partial<Saved>): void {
    this.saved = { ...this.saved, ...change };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.saved));
    } catch {
      this.error = "Could not save the calendar sync settings on this device";
    }
  }
}
