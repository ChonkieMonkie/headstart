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

// The heart of the app. Opens the event log (SQLite in the app, memory in a
// plain browser with `pnpm dev`), runs commands against it and holds what the
// screens share. Each area of the app has its own class in ./study/, reached
// from here: `study.session`, `study.planning`, `study.rewards` and so on.
// Rules live in `@headstart/core`; these classes only wire them up.

import {
  type CommandResult,
  type CoreContext,
  type Course,
  changeSettings,
  completeLookahead,
  computeStats,
  crateOdds,
  createUlidFactory,
  DEFAULT_SETTINGS,
  defaultContext,
  type EventStore,
  type ExportFile,
  exportCsv,
  type LevelInfo,
  levelInfo,
  localDayKey,
  MemoryEventStore,
  type OddsRow,
  owns,
  type ProgressState,
  presetFor,
  presetRange,
  type Reflection,
  readDeveloperToken,
  type Settings,
  type StatsFilter,
  type StatsPreset,
  type StatsReport,
  StudyEngine,
  type StudyEvent,
  type StudyStats,
  saveReflection,
  statsFor,
  type Task,
  unopenedCrates,
  weekOf,
} from "@headstart/core";
import { Backups } from "./backups.svelte.ts";
import { moveClock, savedClockOffset, savedProfile } from "./debug-clock.ts";
import { dndWasLeftOn, markDnd } from "./focusTools.svelte.ts";
import {
  dnd,
  listenToShell,
  publishPanel,
  readDeveloperTokenFile,
  takeLaunchStart,
} from "./shell.ts";
import { DEBUG_DATABASE_URL, SqliteEventStore } from "./storage/sqlite.ts";
import { Buddy } from "./study/buddy.ts";
import { copy } from "./study/copy.ts";
import { DevTools } from "./study/devtools.svelte.ts";
import { Planning } from "./study/planning.ts";
import { Reviews } from "./study/reviews.svelte.ts";
import { Rewards } from "./study/rewards.svelte.ts";
import { Sessions } from "./study/session.svelte.ts";
import { ShellSync } from "./study/shellSync.ts";
import { inTauri } from "./tauri.ts";

const MINUTE = 60_000;

export interface ProgressSummary {
  level: LevelInfo;
  stardust: number;
  sessions: number;
  focusMinutes: number;
  crateProgress: number;
  crateEvery: number;
  cratesWaiting: number;
  itemsOwned: number;
  onTimeStreak: number;
  /** Study Crate odds, with Epic and Legendary pity counted from your history. */
  studyCrateOdds: OddsRow[];
}

export class Study {
  readonly session = new Sessions(this);
  readonly planning = new Planning(this);
  readonly reviews = new Reviews(this);
  readonly rewards = new Rewards(this);
  readonly buddy = new Buddy(this);
  readonly devtools = new DevTools(this);
  readonly shell = new ShellSync(this);

  engine: StudyEngine | null = null;

  ready = $state(false);

  error = $state<string | null>(null);

  /** Why the last change could not be saved. Shown over every screen until dismissed. */
  saveError = $state<string | null>(null);

  /** Copies of the database on this computer. */
  readonly backups = new Backups();

  /** Bumped on every change to the log, so views that read the state update. */
  version = $state(0);

  summary = $state<ProgressSummary | null>(null);

  /** The weekly look-ahead is open (from Today, the Plan page or its notification). */
  lookaheadOpen = $state(false);

  /** A short message for the Today screen, such as a discarded session. */
  notice = $state<string | null>(null);

  /** Ticks every second while a timer runs and every 30 seconds otherwise. */
  now = $state(Date.now());

  /** Makes ids that sort by the time they were made. */
  readonly newId = createUlidFactory();

  #statsCache = new Map<string, StudyStats>();

  #stopListening: () => void = () => {};

  onCheckUpdates: () => void = () => {};

  /** The engine state. Read `version` first in reactive code so it re-runs. */
  get state(): ProgressState | null {
    this.version;
    return this.engine?.state ?? null;
  }

  get context(): CoreContext {
    return this.engine?.context ?? defaultContext;
  }

  get courses(): Course[] {
    const state = this.state;
    if (!state) return [];
    return [...state.courses.values()]
      .filter((c) => !c.archived)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(copy);
  }

  get archivedCourses(): Course[] {
    const state = this.state;
    if (!state) return [];
    return [...state.courses.values()].filter((c) => c.archived);
  }

  tasksOf(courseId: string): Task[] {
    const state = this.state;
    if (!state) return [];
    return [...state.tasks.values()]
      .filter((t) => t.courseId === courseId)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(copy);
  }

  course(id: string | null): Course | null {
    const course = id ? this.state?.courses.get(id) : undefined;
    return course ? copy(course) : null;
  }

  task(id: string | null): Task | null {
    const task = id ? this.state?.tasks.get(id) : undefined;
    return task ? copy(task) : null;
  }

  /** Everything on the Stats page for a range and courses, also used by the exports. */
  statsFor(filter: StatsFilter): StatsReport | null {
    const state = this.state;
    if (!state) return null;
    this.version;
    return statsFor(state, filter, this.context, this.now);
  }

  /** The CSV export files for a range and courses. */
  exportCsv(filter: StatsFilter, includeNotes: boolean): ExportFile[] {
    const state = this.state;
    return state ? exportCsv(state, filter, this.context, Date.now(), { includeNotes }) : [];
  }

  /** The range of a Stats preset, ending today. */
  rangeOf(preset: Exclude<StatsPreset, "custom">): { from: number; to: number } {
    const state = this.state;
    return state ? presetRange(preset, state, this.now) : { from: this.now, to: this.now };
  }

  /**
   * Stats only change with the log or the day, so they are worked out once
   * per change instead of on every tick of the clock.
   */
  stats(days = 7): StudyStats | null {
    const state = this.state;
    if (!state) return null;
    const key = `${this.version}:${days}:${localDayKey(this.now)}`;
    const cached = this.#statsCache.get(key);
    if (cached) return cached;
    if (this.#statsCache.size > 8) this.#statsCache.clear();
    const stats = computeStats(state, { now: this.now, days });
    this.#statsCache.set(key, stats);
    return stats;
  }

  /** Recall notes of a course, newest first. */
  recallsOf(courseId: string, limit = 3): { endedAt: number; text: string }[] {
    const state = this.state;
    if (!state) return [];
    return [...state.sessions.values()]
      .filter((r) => r.courseId === courseId && r.recallText)
      .sort((a, b) => b.endedAt - a.endedAt)
      .slice(0, limit)
      .map((r) => ({ endedAt: r.endedAt, text: r.recallText ?? "" }));
  }

  get settings(): Settings {
    return this.state?.settings ?? DEFAULT_SETTINGS;
  }

  async saveSettings(changes: Partial<Settings>): Promise<string | null> {
    const result = await this.run((s) => changeSettings(s, changes));
    return result.ok || result.reason === "Nothing changed" ? null : result.reason;
  }

  reflection(week: string): Reflection | null {
    const found = this.state?.reflections.get(week);
    return found ? copy(found) : null;
  }

  async saveReflection(
    week: string,
    answers: { well: string; blocked: string; change: string },
  ): Promise<string | null> {
    const result = await this.run((s) => saveReflection(s, { week, ...answers }));
    return result.ok ? null : result.reason;
  }

  /** Notes that this week's look-ahead was finished (it counts for a plaque). */
  async lookaheadDone(): Promise<void> {
    const week = weekOf(localDayKey(Date.now()));
    await this.run((s) => completeLookahead(s, week));
  }

  async open(): Promise<void> {
    try {
      let store: EventStore;
      let deviceId: string;
      if (inTauri) {
        const real = await SqliteEventStore.open();
        this.devtools.installId = await real.deviceId(() => this.newId());
        // The developer menu needs a token signed for this installation.
        const token = await readDeveloperTokenFile();
        this.devtools.developer = token ? readDeveloperToken(token, this.devtools.installId) : null;
        this.devtools.profile = this.devtools.developer ? savedProfile() : "real";
        if (this.devtools.profile === "debug") {
          const debug = await SqliteEventStore.open(DEBUG_DATABASE_URL);
          this.devtools.debugStore = debug;
          store = debug;
          deviceId = await debug.deviceId(() => this.newId());
        } else {
          store = real;
          this.backups.use(real);
          deviceId = this.devtools.installId;
        }
      } else {
        store = new MemoryEventStore();
        deviceId = "browser-preview";
        this.devtools.installId = deviceId;
        // In the dev server only, ?developer opens a debug profile in memory to work on the menu.
        if (import.meta.env.DEV && new URLSearchParams(location.search).has("developer")) {
          this.devtools.developer = {
            v: 1,
            kind: "developer",
            installId: deviceId,
            issuedAt: "",
            grants: [],
          };
          this.devtools.profile = "debug";
        }
      }
      if (this.devtools.profile === "debug") {
        this.devtools.offset = savedClockOffset();
        moveClock(this.devtools.offset);
      }
      const ctx =
        this.devtools.profile === "debug" ? { ...defaultContext, debug: true } : defaultContext;
      this.engine = await StudyEngine.open(store, { deviceId, newId: this.newId }, ctx);
      this.engine.subscribe(() => this.#refresh());
      this.#stopListening = listenToShell({
        onTrayAction: (action) => this.shell.onTrayAction(action),
        onTimerDone: (kind) => (kind === "focus" ? this.session.finish() : this.session.endBreak()),
        onStartOrShow: () => {
          if (!this.session.active) this.session.start({ auto: true });
        },
        onCheckUpdates: () => this.onCheckUpdates(),
        onPanelReady: () => publishPanel(this.shell.panelSnapshot()),
        onGuardNudge: () => this.session.logDistraction(),
        onGuardAllowed: () => {
          this.session.distractions = Math.max(0, this.session.distractions - 1);
        },
      });
      // A session left running when the app quit carries on, or finishes now.
      const running = this.engine.state.active;
      if (running) this.session.preset = presetFor(running.plannedMs / MINUTE);
      // A Focus left on by a session that never got to end it (the app crashed).
      if (!running && dndWasLeftOn()) {
        markDnd(false);
        dnd.set(false, true).catch(() => {});
      }
      // Levels reached before this start are not news.
      this.rewards.seenLevel = levelInfo(this.engine.state.xp, ctx.rewards).level;
      this.rewards.noteLevelsRescaled();
      this.#refresh();
      this.ready = true;
      void this.backups.daily();
      if (await takeLaunchStart()) await this.session.start({ auto: true });
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    }
  }

  close(): void {
    this.#stopListening();
    if (this.session.ticker) clearInterval(this.session.ticker);
  }

  /** Runs a command and returns its result, so forms can show why it failed. */
  async run<E extends StudyEvent>(
    command: (state: ProgressState, ctx: CoreContext) => CommandResult<E>,
  ): Promise<CommandResult<E>> {
    try {
      return await this.commit(command);
    } catch (error) {
      // The store refused (a full disk, say). Nothing changed on screen either.
      this.saveError = error instanceof Error ? error.message : String(error);
      return { ok: false, reason: "Could not save. Try again." };
    }
  }

  /** Like `run`, but throws when the change cannot be saved. */
  async commit<E extends StudyEvent>(
    command: (state: ProgressState, ctx: CoreContext) => CommandResult<E>,
  ): Promise<CommandResult<E>> {
    if (!this.engine) return { ok: false, reason: "Still loading" };
    return this.engine.run(command);
  }

  #refresh(): void {
    if (!this.engine) return;
    const { state, context } = this.engine;
    this.session.active = state.active ? { ...state.active } : null;
    this.summary = {
      level: levelInfo(state.xp, context.rewards),
      stardust: state.stardust,
      sessions: state.completedSessions,
      focusMinutes: state.focusMinutes,
      crateProgress: state.crateProgress,
      crateEvery: context.rewards.studyCrateEvery,
      cratesWaiting: unopenedCrates(state).length,
      itemsOwned: context.catalog.filter((item) => owns(state, item.id)).length,
      onTimeStreak: state.onTimeStreak,
      studyCrateOdds: crateOdds(context.crates.crates.study, context.crates, state.pity),
    };
    this.version += 1;
    this.shell.syncReminders();
    this.session.sync();
    this.rewards.settle();
  }
}
