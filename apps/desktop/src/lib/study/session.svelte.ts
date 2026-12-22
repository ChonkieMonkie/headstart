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

// The running day: focus sessions, the breaks between them, the "session
// complete" step, the window layout, and the guard and Do Not Disturb that
// follow a session.

import {
  type ActiveSession,
  abandonSession,
  assignTodo,
  breakAfter,
  type Course,
  completeSession,
  completeTask,
  completeTodo,
  extendSession,
  focusedMs,
  isOnTime,
  isTimeUp,
  localDayKey,
  openTodos,
  pauseSession,
  planForTask,
  planToStartNow,
  presetFor,
  rateSession,
  remainingMs,
  reopenTodo,
  resumeSession,
  retargetSession,
  sessionInBlock,
  setSessionMode,
  startSession,
  type Task,
  TIMER_PRESETS,
  type TimerPreset,
  type Todo,
  todosForPlan,
  todosForSession,
  type WorkMode,
  writeRecall,
} from "@headstart/core";
import { FocusTools, markDnd } from "../focusTools.svelte.ts";
import { dnd, type FocusLayout, guard, publishPanel, setFocusLayout, setTimer } from "../shell.ts";
import type { Study } from "../study.svelte.ts";
import { inTauri } from "../tauri.ts";
import { copy } from "./copy.ts";

const MINUTE = 60_000;
/** In the app the shell announces the end of a timer (and notifies). The UI
 * only steps in itself if that announcement is this late. */
const SHELL_GRACE_MS = inTauri ? 3_000 : 0;

/** The countdown before the next session starts by itself after a break. */
const AUTO_START_MS = 10_000;

const REMINDER_REFRESH_MS = 10 * MINUTE;

const LAYOUT_KEY = "headstart.focusLayout";

export type PresetId = keyof typeof TIMER_PRESETS;

export interface BreakTimer {
  endsAt: number;
  minutes: number;
  long: boolean;
}

/** What the session that just ended earned, for the "session complete" step. */
export interface Completion {
  sessionId: string;
  focusMinutes: number;
  baseXp: number;
  onTimeXp: number;
  distractionFreeXp: number;
  recallBonusXp: number;
  minRecallChars: number;
  onTimeStreak: number;
  onTime: boolean | null;
  crateEarned: boolean;
  course: Course | null;
  task: Task | null;
  /** To-dos the session carried, or the task's first open one if it had none. */
  todos: Todo[];
}

export interface StartOptions {
  /** Carry out this planned session. */
  planId?: string;
  taskId?: string;
  /** Length in minutes; defaults to the plan's length or 25. */
  minutes?: number;
  /** Without a plan or task: carry out the plan that is due now, if any. */
  auto?: boolean;
  /** Show the focus view. False when started from the tray. */
  show?: boolean;
  /**
   * To-dos of the task to bring along. Left out, a session for a task brings
   * the task's next step, unless a plan already brings to-dos.
   */
  todoIds?: string[];
  /** The work mode. Left out, the task's last mode is used. */
  mode?: WorkMode | null;
  /** Open the due reviews over the focus view once the session runs. */
  withReviews?: boolean;
}

export class Sessions {
  constructor(private readonly study: Study) {}

  /** The running session, copied out of the engine so the UI reacts to it. */
  active = $state<ActiveSession | null>(null);

  breakTimer = $state<BreakTimer | null>(null);

  /**
   * The break that waits for the reflection: it starts when the "session
   * complete" notes are saved or skipped, so writing them does not eat it.
   */
  breakPending = $state<{ ms: number; minutes: number; long: boolean } | null>(null);

  /** The break is over (or skipped) and the next session waits to be started. */
  breakOver = $state(false);

  /** A start waiting for the user to pick which of the task's to-dos to bring. */
  choosing = $state<{ taskId: string; options: StartOptions } | null>(null);

  /** When the next session starts by itself, during the short countdown after a break. */
  startingAt = $state<number | null>(null);

  completion = $state<Completion | null>(null);

  distractions = $state(0);

  /** The distraction guard's apps and the Do Not Disturb choice, kept on this computer. */
  readonly tools = new FocusTools();

  /** Do Not Disturb is on because of the running session. */
  dndActive = $state(false);

  /** Why Do Not Disturb could not be switched, if it could not. */
  dndError = $state<string | null>(null);

  /** What the guard was last told to watch, so the shell is only told on a change. */
  #guardKey = "";

  /** The session in which turning Do Not Disturb on failed. */
  #dndFailedIn: string | null = null;

  layout = $state<FocusLayout>("normal");

  preset: TimerPreset = TIMER_PRESETS.classic;

  #finishing = false;

  ticker: ReturnType<typeof setInterval> | null = null;

  #tickEvery = 0;

  /** The window cannot be seen, so the screen need not tick every second. */
  #hidden = false;

  get remaining(): number {
    if (this.active) return remainingMs(this.active, this.study.now);
    if (this.breakTimer) return this.breakTimer.endsAt - this.study.now;
    return 0;
  }

  get paused(): boolean {
    return this.active?.pausedAt != null;
  }

  /** Share of the running timer that is done, 0 to 1. */
  get progress(): number {
    if (this.active) {
      const target = this.active.plannedMs + this.active.extendedMs;
      return Math.min(1, focusedMs(this.active, this.study.now) / target);
    }
    if (this.breakTimer) {
      return 1 - Math.max(0, this.remaining) / (this.breakTimer.minutes * MINUTE);
    }
    return 0;
  }

  /** The layout to use when a session starts, remembered between sessions. */
  get preferredLayout(): FocusLayout {
    try {
      const saved = localStorage.getItem(LAYOUT_KEY);
      if (saved === "full" || saved === "compact" || saved === "normal") return saved;
    } catch {
      // storage can be unavailable; fall back to the normal window
    }
    return "normal";
  }

  /** Changes the work mode of the running or a finished session. */
  async setMode(sessionId: string, mode: WorkMode | null): Promise<void> {
    await this.study.run((s) => setSessionMode(s, sessionId, mode));
  }

  /** The mode last used for a task, so it is usually already picked. */
  lastModeFor(taskId: string | null): WorkMode | null {
    const state = this.study.engine?.state;
    if (!state || !taskId) return null;
    let latest: { at: number; mode: WorkMode } | null = null;
    for (const r of state.sessions.values()) {
      if (r.taskId === taskId && r.mode && (!latest || r.endedAt > latest.at))
        latest = { at: r.endedAt, mode: r.mode };
    }
    return latest?.mode ?? null;
  }

  /** The running session's to-dos, done ones included. */
  get sessionTodos(): Todo[] {
    const state = this.study.state;
    const active = this.active;
    return state && active ? todosForSession(state, active.sessionId).map(copy) : [];
  }

  /**
   * The task's open to-dos that a new session could bring along: not in a
   * plan or a session yet. Empty when a plan for the task brings its own.
   */
  startChoices(taskId: string): Todo[] {
    const state = this.study.engine?.state;
    if (!state) return [];
    const plan = planForTask(state, taskId, Date.now(), this.study.engine?.context.dayKey);
    if (plan && todosForPlan(state, plan.id).length > 0) return [];
    const task = state.tasks.get(taskId);
    if (!task) return [];
    return openTodos(state, task.courseId, taskId)
      .filter((t) => t.planId === null && t.sessionId === null)
      .map(copy);
  }

  /**
   * Starting from a task's Start button: asks which to-dos to bring when
   * there is a choice (two or more), otherwise starts straight away.
   */
  async startTask(taskId: string, options: Omit<StartOptions, "taskId"> = {}): Promise<void> {
    if (this.startChoices(taskId).length >= 2) {
      this.choosing = { taskId, options: { ...options, taskId } };
      return;
    }
    await this.start({ ...options, taskId });
  }

  /** Finishes a start that was waiting for the to-do choice. */
  async startChosen(todoIds: string[], mode?: WorkMode | null): Promise<void> {
    const choosing = this.choosing;
    this.choosing = null;
    if (choosing)
      await this.start({ ...choosing.options, todoIds, ...(mode !== undefined ? { mode } : {}) });
  }

  async start(options: StartOptions = {}): Promise<void> {
    const engine = this.study.engine;
    if (!engine || engine.state.active) return;
    const now = Date.now();
    const rules = engine.context.rewards;
    let planId = options.planId;
    // Starting a task carries out today's plan for it (and brings its to-dos),
    // even at another time than planned. Only a start in the plan's own slot
    // counts for on time.
    let adoptPlan = false;
    if (!planId && options.taskId) {
      const plan = planForTask(engine.state, options.taskId, now, engine.context.dayKey);
      if (plan) {
        planId = plan.id;
        adoptPlan = !isOnTime(now, plan.startAt, rules);
      }
    }
    if (!planId && !options.taskId && options.auto) {
      planId = planToStartNow(engine.state, now, rules)?.id;
    }
    const plan = planId ? engine.state.plans.get(planId) : undefined;
    // A plan started before its on-time window (up to 30 minutes early) is
    // carried out without scoring its start, like one started from its task.
    if (plan && options.planId && !isOnTime(now, plan.startAt, rules) && now < plan.startAt) {
      adoptPlan = true;
    }
    const minutes = options.minutes ?? plan?.minutes ?? engine.state.settings.focusMinutes;
    // Bring the chosen to-dos, or else the task's next step, unless the plan
    // brings its own. A plan for a task brings that task's next step too.
    const planBrings = planId ? todosForPlan(engine.state, planId).length > 0 : false;
    const bringTask = options.taskId ?? plan?.taskId ?? null;
    const bring =
      options.todoIds ??
      (bringTask && !planBrings
        ? this.startChoices(bringTask)
            .slice(0, 1)
            .map((t) => t.id)
        : []);
    const mode =
      options.mode === undefined
        ? this.lastModeFor(options.taskId ?? plan?.taskId ?? null)
        : options.mode;
    const result = await this.study.run((s) =>
      startSession(s, {
        sessionId: this.study.newId(),
        plannedMinutes: minutes,
        ...(planId ? { planId } : {}),
        ...(adoptPlan ? { adoptPlan } : {}),
        ...(options.taskId ? { taskId: options.taskId } : {}),
        ...(mode ? { mode } : {}),
        now,
        ...(engine.context.dayKey ? { dayKey: engine.context.dayKey } : {}),
      }),
    );
    if (!result.ok) {
      this.study.notice = result.reason;
      return;
    }
    const sessionId = result.event.sessionId;
    for (const todoId of bring) await this.study.run((s) => assignTodo(s, todoId, { sessionId }));
    this.preset = presetFor(minutes);
    this.distractions = 0;
    this.completion = null;
    this.study.notice = null;
    this.breakTimer = null;
    this.breakPending = null;
    this.breakOver = false;
    this.startingAt = null;
    this.sync();
    if (options.show !== false)
      await this.setLayout(options.withReviews ? "normal" : this.preferredLayout);
    if (options.withReviews) this.study.reviews.openReviews();
  }

  async pause(): Promise<void> {
    await this.study.run(pauseSession);
  }

  async resume(): Promise<void> {
    await this.study.run(resumeSession);
  }

  async togglePause(): Promise<void> {
    await (this.paused ? this.resume() : this.pause());
  }

  /** Called when the window is hidden or shown again. */
  setHidden(hidden: boolean): void {
    if (this.#hidden === hidden) return;
    this.#hidden = hidden;
    this.sync();
  }

  /** Moves the running session to another course or task. */
  async retarget(target: {
    courseId: string | null;
    taskId: string | null;
  }): Promise<string | null> {
    const result = await this.study.run((s) => retargetSession(s, target));
    if (result.ok) this.sync();
    return result.ok ? null : result.reason;
  }

  async extend(minutes = 5): Promise<void> {
    await this.study.run((s) => extendSession(s, minutes));
  }

  logDistraction(): void {
    if (this.active) this.distractions += 1;
  }

  /** Ends the session early. Time spent still counts; under a minute is discarded. */
  async end(): Promise<void> {
    if (!this.study.engine?.state.active) return;
    if (focusedMs(this.study.engine.state.active, Date.now()) < MINUTE) {
      if (!(await this.study.run(abandonSession)).ok) return;
      this.study.notice = "Session ended. It was under a minute, so nothing was saved.";
      this.sync();
      await this.setLayout("normal");
      return;
    }
    await this.finish();
  }

  skipBreak(): void {
    if (!this.breakTimer) return;
    this.breakTimer = null;
    this.breakOver = true;
    this.sync();
  }

  /** The break ran out: wait for the next session, or count down to it. */
  endBreak(): void {
    if (!this.breakTimer) return;
    this.breakTimer = null;
    this.breakOver = true;
    if (this.study.engine?.state.settings.autoStartNext)
      this.startingAt = Date.now() + AUTO_START_MS;
    this.sync();
  }

  /**
   * Starts the next session of a study block: the plan that is due, or else
   * another session for the task the last one was for.
   */
  async startNext(options: { show?: boolean } = {}): Promise<void> {
    const state = this.study.engine?.state;
    if (!state) return;
    const show = options.show === false ? { show: false } : {};
    if (planToStartNow(state, Date.now(), this.study.context.rewards)) {
      return this.start({ auto: true, ...show });
    }
    let last: { endedAt: number; taskId: string | null } | null = null;
    for (const record of state.sessions.values()) {
      if (!last || record.endedAt > last.endedAt) last = record;
    }
    const task = last?.taskId ? state.tasks.get(last.taskId) : undefined;
    return this.start(task && !task.done ? { taskId: task.id, ...show } : { auto: true, ...show });
  }

  /** Stops the countdown to the next session, but keeps the "start" offer. */
  cancelAutoStart(): void {
    this.startingAt = null;
    this.sync();
  }

  /** Ends the study block: no break, no next session waiting. */
  doneForToday(): void {
    this.#blockEndedAt = Date.now();
    this.breakTimer = null;
    this.breakPending = null;
    this.breakOver = false;
    this.startingAt = null;
    this.study.notice = "Done for today. Nice work!";
    this.sync();
  }

  /** The number the next session gets today, counting from 1. */
  get nextSessionNumber(): number {
    this.study.version;
    return this.sessionsToday() + 1;
  }

  /**
   * Saves the "session complete" step: the recall, the focus rating and the
   * next step for the task. Empty fields are simply skipped.
   */
  async saveCompletion(input: {
    recall: string;
    /** "A question for future you", the front of the note's reviews. */
    question?: string;
    /** The work mode, as picked or changed on the screen. */
    mode?: WorkMode | null;
    rating: number | null;
    /** To-dos ticked off on the "session complete" screen. */
    done: ReadonlySet<string>;
    /** A to-do to add for next time. */
    nextTodo: string;
    taskDone: boolean;
  }): Promise<string | null> {
    const completion = this.completion;
    if (!completion) return null;
    const { sessionId, task, course } = completion;
    if (input.recall.trim()) {
      const result = await this.study.commit((s) =>
        writeRecall(s, sessionId, input.recall.trim(), input.question),
      );
      if (!result.ok) return result.reason;
    }
    if (
      input.mode !== undefined &&
      input.mode !== (this.study.state?.sessions.get(sessionId)?.mode ?? null)
    ) {
      await this.study.commit((s) => setSessionMode(s, sessionId, input.mode ?? null));
    }
    if (input.rating !== null)
      await this.study.commit((s) => rateSession(s, sessionId, input.rating ?? 0));
    for (const todo of completion.todos) {
      const current = this.study.state?.todos.get(todo.id);
      if (!current) continue;
      if (input.done.has(todo.id) && !current.done)
        await this.study.commit((s) => completeTodo(s, todo.id, sessionId));
      if (!input.done.has(todo.id) && current.done && current.doneInSessionId === sessionId) {
        await this.study.commit((s) => reopenTodo(s, todo.id));
      }
    }
    const courseId = course?.id ?? task?.courseId;
    if (input.nextTodo.trim() && courseId) {
      const reason = await this.study.planning.addTodo({
        courseId,
        taskId: task?.id ?? null,
        text: input.nextTodo,
      });
      if (reason) return reason;
    }
    if (task && input.taskDone) await this.study.commit((s) => completeTask(s, task.id));
    this.#closeCompletion();
    return null;
  }

  dismissCompletion(): void {
    this.#closeCompletion();
  }

  /** Session complete is done with: its plaques were seen, and a new level can show. */
  #closeCompletion(): void {
    this.completion = null;
    this.study.rewards.newPlaques = [];
    this.#startPendingBreak();
    this.study.rewards.checkLevel();
  }

  /** Starts the break that waited for the reflection, counting from now. */
  #startPendingBreak(): void {
    const rest = this.breakPending;
    if (!rest) return;
    this.breakPending = null;
    this.breakTimer = { endsAt: Date.now() + rest.ms, minutes: rest.minutes, long: rest.long };
    this.sync();
  }

  /** Switches the window layout. During a session the choice is remembered. */
  async setLayout(layout: FocusLayout): Promise<void> {
    if (this.active) {
      try {
        localStorage.setItem(LAYOUT_KEY, layout);
      } catch {
        // not remembered, which is fine
      }
    }
    this.layout = layout;
    await setFocusLayout(layout);
  }

  async finish(): Promise<void> {
    const engine = this.study.engine;
    const active = engine?.state.active;
    if (!engine || !active || this.#finishing) return;
    this.#finishing = true;
    try {
      const cratesBefore = engine.state.crates.length;
      const result = await this.study.run((s) =>
        completeSession(s, { distractions: this.distractions }),
      );
      if (!result.ok) return;
      const record = engine.state.sessions.get(active.sessionId);
      const rules = engine.context.rewards;
      if (record) {
        this.completion = {
          sessionId: record.sessionId,
          focusMinutes: record.score.focusMinutes,
          baseXp: record.score.baseXp,
          onTimeXp: record.score.onTimeXp,
          distractionFreeXp: record.score.distractionFreeXp,
          recallBonusXp: rules.recallBonusXp,
          minRecallChars: rules.minRecallChars,
          onTimeStreak: engine.state.onTimeStreak,
          onTime: record.score.onTime,
          crateEarned: engine.state.crates.length > cratesBefore,
          course: this.study.course(record.courseId),
          task: this.study.task(record.taskId),
          todos: this.#completionTodos(record.sessionId, record.taskId),
        };
      }
      const rest = breakAfter(this.sessionInBlock(), this.preset);
      this.breakTimer = null;
      this.breakPending = null;
      this.breakOver = !engine.state.settings.autoBreak;
      if (engine.state.settings.autoBreak) {
        this.breakPending = { ms: rest.ms, minutes: rest.minutes, long: rest.long };
        // Nothing to write about (no record): the break starts right away.
        if (!this.completion) this.#startPendingBreak();
      }
      this.sync();
      if (this.layout !== "normal") await this.setLayout("normal");
    } finally {
      this.#finishing = false;
    }
  }

  /** The session's to-dos, or the task's first open to-do when it had none. */
  #completionTodos(sessionId: string, taskId: string | null): Todo[] {
    const state = this.study.engine?.state;
    if (!state) return [];
    const own = todosForSession(state, sessionId);
    if (own.length > 0 || !taskId) return own.map((t) => ({ ...t }));
    const task = state.tasks.get(taskId);
    const first = task ? openTodos(state, task.courseId, taskId)[0] : undefined;
    return first ? [{ ...first }] : [];
  }

  /** "Done for today" ends the study block, even if the next session is soon. */
  #blockEndedAt = Number.NEGATIVE_INFINITY;

  /** Which session of the current study block the last one is, for the length of the break. */
  sessionInBlock(extra: { startedAt: number; endedAt: number }[] = []): number {
    const sessions = this.study.engine ? [...this.study.engine.state.sessions.values()] : [];
    return sessionInBlock([...sessions, ...extra], this.preset, this.#blockEndedAt);
  }

  sessionsToday(): number {
    if (!this.study.engine) return 0;
    const today = localDayKey(Date.now());
    let count = 0;
    for (const record of this.study.engine.state.sessions.values()) {
      if (localDayKey(record.endedAt) === today) count += 1;
    }
    return count;
  }

  /** Pushes the running timer to the tray and panel, and keeps the screen ticking. */
  sync(): void {
    this.study.now = Date.now();
    // Every second while a countdown is on screen. Hidden, the shell ends the
    // timer and notifies, so a slow tick is only a backup; the countdown to
    // the next session still needs every second.
    const counting = this.active !== null || this.breakTimer !== null;
    const every =
      this.startingAt !== null || (counting && !this.#hidden) ? 1000 : counting ? 15_000 : 30_000;
    if (every !== this.#tickEvery) {
      if (this.ticker) clearInterval(this.ticker);
      this.ticker = setInterval(() => this.#tick(), every);
      this.#tickEvery = every;
    }
    setTimer(this.study.shell.timerSnapshot());
    publishPanel(this.study.shell.panelSnapshot());
    this.#syncTools();
  }

  /** Call after changing the focus tools in Settings, so a running session follows. */
  toolsChanged(): void {
    this.#syncTools();
  }

  /**
   * Keeps the distraction guard and Do Not Disturb in step with the session:
   * the guard watches while a session runs (not while it is paused), and Do
   * Not Disturb stays on from the start of a session to its end.
   */
  #syncTools(): void {
    const session = this.active;
    const tools = this.tools;
    const watch = tools.guardOn && tools.apps.length > 0 && session?.pausedAt === null;
    const key = watch ? `${session.sessionId}|${JSON.stringify(tools.apps)}` : "";
    if (key !== this.#guardKey) {
      this.#guardKey = key;
      const told = watch
        ? guard.start(session.sessionId, $state.snapshot(tools.apps))
        : guard.stop();
      told.catch(() => {});
    }
    // After a failure, the same session does not try again: once is enough to tell.
    const quiet = tools.dndOn && session !== null && session.sessionId !== this.#dndFailedIn;
    if (quiet !== this.dndActive) {
      this.dndActive = quiet;
      markDnd(quiet);
      const sessionId = session?.sessionId ?? null;
      dnd.set(quiet).then(
        () => {
          this.dndError = null;
        },
        (error) => {
          this.dndError = String(error);
          if (quiet) {
            this.#dndFailedIn = sessionId;
            this.dndActive = false;
            markDnd(false);
          }
        },
      );
    }
  }

  #tick(): void {
    this.study.now = Date.now();
    // Normally the shell's `timer://done` ends the timer; this is the backup.
    if (this.active && isTimeUp(this.active, this.study.now - SHELL_GRACE_MS)) this.finish();
    else if (this.breakTimer && this.study.now - SHELL_GRACE_MS >= this.breakTimer.endsAt) {
      this.endBreak();
    } else if (this.startingAt !== null && this.study.now >= this.startingAt) {
      this.startingAt = null;
      this.startNext();
    }
    void this.study.backups.daily(this.study.now);
    if (this.study.now - this.study.shell.remindersAt > REMINDER_REFRESH_MS)
      this.study.shell.syncReminders();
  }
}
