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

// Typed bridge to the Rust shell (src-tauri). Every call is a no-op outside
// Tauri, so the UI also runs in a plain browser with `pnpm dev`.

import type { MascotId, Slot } from "@headstart/content";
import type { Mood } from "@headstart/ui";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { inTauri } from "./tauri.ts";

export type FocusLayout = "normal" | "full" | "compact";
export type TimerKind = "focus" | "break";

/** Actions from the tray menu, see `src-tauri/src/tray.rs`. */
export type TrayAction =
  | "start"
  | "start-five"
  | "pause"
  | "resume"
  | "extend"
  | "end"
  | "skip-break"
  | "done-today"
  | "full"
  | "compact"
  /** The main window was opened from the tray or panel: leave the compact timer. */
  | "open"
  /** Open today's reviews in the main window. */
  | "review"
  /** Ticks a to-do of the running session off (or back on), from the panel. */
  | `toggle-todo:${string}`
  /** Parks a thought, typed in the panel. */
  | `park:${string}`;

export interface TimerSnapshot {
  kind: TimerKind;
  /** When the countdown reaches zero (epoch ms), or null while paused. */
  endsAt: number | null;
  remainingMs: number;
  /** The whole countdown, for the progress ring in the tray. */
  totalMs: number;
  doneTitle: string;
  doneBody: string;
  /** Play a short sound with the notification. */
  chime: boolean;
}

/** Shows the countdown in the tray and arms the end-of-timer notification. */
export async function setTimer(timer: TimerSnapshot | null): Promise<void> {
  if (inTauri) await invoke("set_timer", { timer });
}

/** Sends a notification right away, to check that notifications get through. */
export async function testNotification(chime: boolean): Promise<boolean> {
  if (!inTauri) return false;
  await invoke("test_notification", { chime });
  return true;
}

export async function setFocusLayout(layout: FocusLayout): Promise<void> {
  if (inTauri) await invoke("set_focus_layout", { layout });
}

export interface ShellReminder {
  id: string;
  at: number;
  title: string;
  body: string;
}

/** Replaces the reminders the shell will show as notifications. */
export async function setReminders(reminders: ShellReminder[]): Promise<void> {
  if (inTauri) await invoke("set_reminders", { reminders });
}

/** The text of a calendar link (https only). Throws a readable message on failure. */
export async function fetchCalendar(url: string): Promise<string> {
  if (inTauri) return invoke<string>("fetch_calendar", { url });
  // In a plain browser most calendar servers block this, but some allow it.
  const response = await fetch(url).catch(() => null);
  if (!response?.ok)
    throw "Could not reach the calendar. In the browser preview, most links are blocked.";
  return response.text();
}

// Apple Calendar (macOS). See src-tauri/src/apple_calendar.rs.

export interface AppleCalendarInfo {
  id: string;
  title: string;
  source: string;
  icloud: boolean;
  writable: boolean;
}

export interface AppleEvent {
  id: string;
  calendarId: string;
  title: string;
  location: string;
  start: number;
  end: number;
  allDay: boolean;
}

export const appleCalendar = {
  status: () => invoke<string>("apple_calendar_status"),
  request: () => invoke<boolean>("apple_calendar_request"),
  list: () => invoke<AppleCalendarInfo[]>("apple_calendar_list"),
  create: (title: string) => invoke<string>("apple_calendar_create", { title }),
  events: (calendarIds: string[], from: number, to: number) =>
    invoke<AppleEvent[]>("apple_calendar_events", { calendarIds, from, to }),
  get: (id: string) => invoke<AppleEvent | null>("apple_calendar_get", { id }),
  save: (event: {
    id: string | null;
    calendarId: string;
    title: string;
    notes: string;
    start: number;
    end: number;
  }) => invoke<string>("apple_calendar_save", { event }),
  delete: (id: string) => invoke<void>("apple_calendar_delete", { id }),
  /** Calls back whenever the calendar database changes, from any app. */
  onChange: (handler: () => void): (() => void) => {
    let stop = () => {};
    listen("apple-calendar-changed", handler).then((unlisten) => (stop = unlisten));
    return () => stop();
  },
};

/**
 * Saves the CSV export in a new folder the user names in the save dialog.
 * Returns the folder, or null when cancelled. In the browser preview each file
 * downloads instead.
 */
export async function saveExport(
  folder: string,
  files: { name: string; text: string }[],
): Promise<string | null> {
  if (inTauri) return invoke<string | null>("save_export", { folder, files });
  for (const file of files) {
    const url = URL.createObjectURL(new Blob([file.text], { type: "text/csv;charset=utf-8" }));
    const link = Object.assign(document.createElement("a"), {
      href: url,
      download: `${folder}-${file.name}`,
    });
    link.click();
    URL.revokeObjectURL(url);
  }
  return "Downloads";
}

/** Opens the system print dialog for the page, where "Save as PDF" is offered. */
export async function printPage(): Promise<void> {
  if (inTauri && /Mac/.test(navigator.userAgent)) {
    await invoke("print_page");
    return;
  }
  window.print();
}

export async function openMainWindow(): Promise<void> {
  if (inTauri) await invoke("open_main_window");
}

export async function hidePanel(): Promise<void> {
  if (inTauri) await invoke("hide_panel");
}

export async function quitApp(): Promise<void> {
  if (inTauri) await invoke("quit_app");
}

/** What the tray panel shows. The main window computes it; the panel only renders it. */
export interface PanelSnapshot {
  timer: TimerSnapshot | null;
  /** The running session, or the next planned one. */
  heading: string | null;
  /** The course of the running session, for the nudge card. */
  course: string | null;
  /** Thoughts parked and not dealt with yet. */
  thoughts: number;
  nextStep: string | null;
  /** The running session's to-dos, with the task each belongs to. */
  todos: { id: string; text: string; task: string | null; done: boolean }[];
  upNext: { time: string; course: string; task: string | null; startsNow: boolean } | null;
  focusTodayMinutes: number;
  sessionsToday: number;
  crateProgress: number;
  crateEvery: number;
  cratesWaiting: number;
  /** Reviews due today (at most ten). */
  reviewsDue: number;
  /** Length of a session started without a plan. */
  focusMinutes: number;
  /** The mascot as it looks right now, or null before one is chosen. */
  mascot: {
    species: MascotId;
    equipped: Partial<Record<Slot, string>>;
    mood: Mood;
    line: string;
  } | null;
}

const PANEL_SNAPSHOT = "panel://snapshot";
const PANEL_READY = "panel://ready";
const TRAY_ACTION = "tray://action";

/** Main window: send the panel what to show. */
export async function publishPanel(snapshot: PanelSnapshot): Promise<void> {
  if (inTauri) await emit(PANEL_SNAPSHOT, snapshot);
}

/** Panel: receive snapshots, and ask for a fresh one right away. */
export function listenToPanelSnapshots(handler: (snapshot: PanelSnapshot) => void): () => void {
  if (!inTauri) return () => {};
  const pending = listen<PanelSnapshot>(PANEL_SNAPSHOT, (e) => handler(e.payload));
  requestPanelSnapshot();
  return () => {
    pending.then((fn) => fn());
  };
}

export function requestPanelSnapshot(): void {
  if (inTauri) emit(PANEL_READY);
}

/** Panel: carry out an action in the main window, exactly like the tray menu. */
export async function sendAction(action: TrayAction): Promise<void> {
  if (inTauri) await emit(TRAY_ACTION, action);
}

/** The developer token file's text, if there is one next to the database. */
export async function readDeveloperTokenFile(): Promise<string | null> {
  return inTauri ? invoke<string | null>("read_developer_token") : null;
}

/** True once if the app was launched with `--start`. */
export async function takeLaunchStart(): Promise<boolean> {
  return inTauri ? invoke<boolean>("take_launch_start") : false;
}

// Copies of the database. See src-tauri/src/backup.rs.

export const backupFiles = {
  /** Where to write the copy for a day or a version, or null when the day has one. */
  start: (label: string) => invoke<string | null>("backup_start", { label }),
  finish: (label: string) => invoke<void>("backup_finish", { label }),
  open: () => invoke<void>("open_backups"),
};

// The distraction guard. See src-tauri/src/guard.rs.

/** An app as the system names it: `id` is a bundle id, a program name or a window class. */
export interface AppInfo {
  id: string;
  name: string;
}

/** An app the user chose to guard. It matches by any of its ids, or by its name. */
export interface GuardedApp {
  name: string;
  ids: string[];
}

/** Stand-ins for the browser preview (`pnpm dev`), where there is no shell to ask. */
const PREVIEW_APPS: { running: AppInfo[]; installed: AppInfo[] } = {
  running: [
    { id: "com.example.notes", name: "Notes" },
    { id: "com.example.music", name: "Music" },
  ],
  installed: [
    { id: "com.hnc.Discord", name: "Discord" },
    { id: "com.tinyspeck.slackmacgap", name: "Slack" },
    { id: "com.example.notes", name: "Notes" },
    { id: "com.example.music", name: "Music" },
    { id: "com.example.chess", name: "Chess" },
  ],
};

export const guard = {
  /** Whether this system can tell which app is in front, and why not if it cannot. */
  support: async (): Promise<{ supported: boolean; reason: string | null }> =>
    inTauri
      ? invoke("guard_support")
      : import.meta.env.DEV
        ? { supported: true, reason: null }
        : { supported: false, reason: "The guard only works in the Headstart app." },
  /** The apps open right now and the apps found on the computer. */
  apps: async (): Promise<{ running: AppInfo[]; installed: AppInfo[] }> =>
    inTauri
      ? invoke("guard_apps")
      : import.meta.env.DEV
        ? PREVIEW_APPS
        : { running: [], installed: [] },
  start: async (session: string, apps: GuardedApp[]): Promise<void> => {
    if (inTauri) await invoke("guard_start", { session, apps });
  },
  stop: async (): Promise<void> => {
    if (inTauri) await invoke("guard_stop");
  },
  /** Nudge card: "I need it for this session". */
  allow: async (): Promise<void> => {
    if (inTauri) await invoke("guard_allow");
  },
  /** Nudge card: "Back to studying". */
  back: async (): Promise<void> => {
    if (inTauri) await invoke("guard_back");
  },
  /** Nudge card: calls back each time the card is shown. */
  onShown: (handler: () => void): (() => void) => {
    if (!inTauri) return () => {};
    const pending = listen("guard://shown", handler);
    return () => {
      pending.then((fn) => fn());
    };
  },
};

// Do Not Disturb during sessions. See src-tauri/src/dnd.rs.

export interface DndStatus {
  /** How this system does it: Shortcuts on macOS, GNOME settings, or not at all. */
  kind: "shortcuts" | "gnome" | "none";
  ready: boolean;
  /** The Shortcuts still to make, by name. */
  missing: string[];
}

export const dnd = {
  status: async (): Promise<DndStatus> =>
    inTauri
      ? invoke("dnd_status")
      : import.meta.env.DEV
        ? {
            kind: "shortcuts",
            ready: false,
            missing: ["Headstart Focus On", "Headstart Focus Off"],
          }
        : { kind: "none", ready: false, missing: [] },
  /** Throws a readable message when it did not work. */
  set: async (on: boolean, recover = false): Promise<void> => {
    if (inTauri) await invoke("dnd_set", { on, recover });
  },
  openSetup: async (): Promise<void> => {
    if (inTauri) await invoke("dnd_open_setup");
  },
};

export interface ShellHandlers {
  onTrayAction: (action: TrayAction) => void;
  /** The guard showed its nudge card: one more distraction. */
  onGuardNudge: () => void;
  /** "I need it for this session": that nudge does not count after all. */
  onGuardAllowed: () => void;
  onTimerDone: (kind: TimerKind) => void;
  /** The global shortcut or `headstart --start`. */
  onStartOrShow: () => void;
  onCheckUpdates: () => void;
  onPanelReady: () => void;
}

/** Subscribes to the shell's events. Returns a function that unsubscribes. */
export function listenToShell(handlers: ShellHandlers): () => void {
  if (!inTauri) return () => {};
  const pending = [
    listen<TrayAction>(TRAY_ACTION, (e) => handlers.onTrayAction(e.payload)),
    listen(PANEL_READY, () => handlers.onPanelReady()),
    listen<TimerKind>("timer://done", (e) => handlers.onTimerDone(e.payload)),
    listen("app://start-or-show", () => handlers.onStartOrShow()),
    listen("tray://check-updates", () => handlers.onCheckUpdates()),
    listen("guard://nudge", () => handlers.onGuardNudge()),
    listen("guard://allowed", () => handlers.onGuardAllowed()),
  ];
  return () => {
    for (const unlisten of pending) unlisten.then((fn) => fn());
  };
}
