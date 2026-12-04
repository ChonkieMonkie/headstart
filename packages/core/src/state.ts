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

// Turns the event log into the state the app shows. Applying the same events
// with the same rules always gives the same state, so rules can be tuned later
// and everything is simply recomputed.

import {
  type CrateRules,
  type CrateType,
  type Item,
  MASCOTS,
  type MascotId,
  type PlaqueDef,
  type RewardRules,
  type Slot,
} from "@headstart/content";
import { NO_PITY, nextPity, type PityState, rarityRank } from "./crates.ts";
import { DEVELOPER_KEYS, readGrant } from "./developer.ts";
import type {
  CrateDrop,
  EventEnvelope,
  FocusRating,
  StudyEvent,
  TaskSize,
  WorkMode,
} from "./events.ts";
import { applyReview, type ReviewRecord, scheduleNote } from "./reviews.ts";
import {
  insightForLevels,
  type LevelInfo,
  levelInfo,
  recallEarnsBonus,
  type SessionScore,
  scoreSession,
} from "./rewards.ts";
import { DEFAULT_SETTINGS, mergeSettings, type Settings } from "./settings.ts";
import { type ActiveSession, focusedMs, targetMs } from "./timer.ts";

const MINUTE = 60_000;

/** Rules and content the projection depends on. */
export interface CoreContext {
  rewards: RewardRules;
  crates: CrateRules;
  catalog: readonly Item[];
  /** The plaques that can be earned. Without it there are none. */
  plaques?: readonly PlaqueDef[];
  /** Calendar day of a moment, for daily limits. Defaults to the local day. */
  dayKey?: (epochMs: number) => string;
  /** The debug profile: developer events apply. Never set for the real profile. */
  debug?: boolean;
  /** Public keys that may sign grants. Defaults to DEVELOPER_KEYS. */
  developerKeys?: readonly string[];
}

export interface SessionRecord {
  sessionId: string;
  startedAt: number;
  endedAt: number;
  plannedMinutes: number;
  score: SessionScore;
  distractions: number;
  recallXp: number;
  recallText: string | null;
  /** "A question for future you", the front of the note's reviews, or null. */
  recallQuestion: string | null;
  /** What kind of studying it was, or null when not picked. */
  mode: WorkMode | null;
  focusRating: FocusRating | null;
  planId: string | null;
  courseId: string | null;
  taskId: string | null;
  /** To-dos the session carried when it ended, done or not. */
  todoIds: string[];
}

export interface Course {
  id: string;
  name: string;
  /** Short code such as "MA1234", or null. */
  code: string | null;
  color: string;
  /** Local date of the exam, "YYYY-MM-DD". */
  examDate: string | null;
  archived: boolean;
  /** When it was archived, or null. Logs before v0.6.0 have the time of the event. */
  archivedAt: number | null;
  createdAt: number;
}

export interface Task {
  id: string;
  courseId: string;
  title: string;
  /** The first open to-do of the task, or "" when every to-do is done. */
  nextStep: string;
  done: boolean;
  createdAt: number;
  completedAt: number | null;
  /** A rough size, or null when not estimated. */
  size: TaskSize | null;
  /** The user's own guess of sessions, or null. Wins over `size`. */
  sessions: number | null;
  /** Local date it should be done by, "YYYY-MM-DD", or null. */
  dueDay: string | null;
}

export interface Todo {
  id: string;
  courseId: string;
  taskId: string | null;
  text: string;
  done: boolean;
  createdAt: number;
  completedAt: number | null;
  /** The session it was ticked off in, if any. */
  doneInSessionId: string | null;
  /** A planned session it is meant for, until that session starts. */
  planId: string | null;
  /** The running session it belongs to. Cleared when that session ends. */
  sessionId: string | null;
  /** Place in its lists, lowest first. New to-dos go last; dragging sets it. */
  order: number;
}

/** The weekly goal as it was set at a moment: study days, and the rest day if any. */
export interface GoalChange {
  at: number;
  studyDays: number;
  restDay: number | null;
}

/** The look back at one week. */
export interface Reflection {
  /** The week's Monday, "YYYY-MM-DD". */
  week: string;
  well: string;
  blocked: string;
  change: string;
  savedAt: number;
}

export interface EarnedPlaque {
  /** The highest tier reached (1 for a one-time plaque). */
  tier: number;
  /** When that tier was reached. */
  at: number;
}

/** A parked thought that has not been dealt with yet. */
export interface Thought {
  id: string;
  text: string;
  parkedAt: number;
  /** The session it was parked in, if any. Only used to suggest a course for a to-do. */
  sessionId: string | null;
}

/** The id of the to-do made from a task's first next step. */
export const firstTodoId = (taskId: string) => `${taskId}:first`;

/** A session planned for a set time. */
export interface Plan {
  id: string;
  startAt: number;
  minutes: number;
  courseId: string | null;
  taskId: string | null;
  cancelled: boolean;
  /** The session that carries it out, once started. */
  sessionId: string | null;
  /** An if-then plan for the start, or null. */
  ifThen: string | null;
  /** The block it was planned in with other sessions, or null on its own. */
  blockId: string | null;
}

/** A calendar link shown as busy time. Its events are fetched, never stored in the log. */
export interface CalendarLink {
  id: string;
  name: string;
  url: string;
  addedAt: number;
}

export interface EarnedCrate {
  id: string;
  type: CrateType;
  /** Random seed for the roll, taken from the id of the event that earned it. */
  seed: string;
  earnedAt: number;
  openedAt: number | null;
  drops: CrateDrop[];
}

export interface ProgressState {
  xp: number;
  /** Insight balance. The name "stardust" is kept because saved events use it. */
  stardust: number;
  mascot: MascotId | null;
  active: ActiveSession | null;
  sessions: Map<string, SessionRecord>;
  completedSessions: number;
  focusMinutes: number;
  onTimeStreak: number;
  bestOnTimeStreak: number;
  /** Qualifying sessions since the last Study Crate. */
  crateProgress: number;
  /** Day → sessions that counted toward crates that day. */
  crateSessionsByDay: Map<string, number>;
  /** Every crate ever earned, oldest first. */
  crates: EarnedCrate[];
  pity: PityState;
  /** Item id → copies received, duplicates included. Owned means at least 1. */
  inventory: Map<string, number>;
  /** Item id → when the first copy came (0 for starter items), for "recently found". */
  foundAt: Map<string, number>;
  equipped: Record<MascotId, Partial<Record<Slot, string>>>;
  courses: Map<string, Course>;
  tasks: Map<string, Task>;
  /** To-dos in the order they were made; lists sort them by `order`. */
  todos: Map<string, Todo>;
  /** The `order` the next new to-do gets: always after every other to-do. */
  nextTodoOrder: number;
  /** Parked thoughts still waiting, oldest first. Dealt-with ones are removed. */
  thoughts: Map<string, Thought>;
  /** Thoughts parked in all, dealt with or not. */
  thoughtsParked: number;
  /** Items made by crafting, in all. */
  itemsCrafted: number;
  /** Every time the study days or the rest day were set, oldest first. */
  goalHistory: GoalChange[];
  /** Missed weeks (by their Monday) that a freeze covers. */
  frozenWeeks: Set<string>;
  /** Missed weeks the user chose not to cover. */
  declinedWeeks: Set<string>;
  /** Week (by its Monday) → the look back at it. */
  reflections: Map<string, Reflection>;
  /** Weeks whose look-ahead was finished. */
  lookaheadWeeks: Set<string>;
  /** Plaque id → the tier reached. */
  plaques: Map<string, EarnedPlaque>;
  /** When the last welcome-back crate was given, or null. */
  lastWelcomeGiftAt: number | null;
  /** The highest level whose Insight has been paid out. */
  levelPaid: number;
  plans: Map<string, Plan>;
  /** Session id → the review schedule of its recall note. */
  reviews: Map<string, ReviewRecord>;
  calendars: Map<string, CalendarLink>;
  settings: Settings;
  lastEventAt: number | null;
}

export function localDayKey(epochMs: number): string {
  const d = new Date(epochMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** One more copy of an item; the first copy notes when it was found. */
function gain(state: ProgressState, itemId: string, at: number): void {
  state.inventory.set(itemId, (state.inventory.get(itemId) ?? 0) + 1);
  if (!state.foundAt.has(itemId)) state.foundAt.set(itemId, at);
}

export function createInitialState(ctx: CoreContext): ProgressState {
  const inventory = new Map<string, number>();
  const foundAt = new Map<string, number>();
  const equipped = {} as ProgressState["equipped"];
  for (const mascot of MASCOTS) equipped[mascot] = {};
  for (const item of ctx.catalog) {
    if (!item.starter) continue;
    inventory.set(item.id, 1);
    foundAt.set(item.id, 0);
    for (const mascot of item.fits ?? []) equipped[mascot][item.slot] = item.id;
  }
  return {
    xp: 0,
    stardust: 0,
    mascot: null,
    active: null,
    sessions: new Map(),
    completedSessions: 0,
    focusMinutes: 0,
    onTimeStreak: 0,
    bestOnTimeStreak: 0,
    crateProgress: 0,
    crateSessionsByDay: new Map(),
    crates: [],
    pity: NO_PITY,
    inventory,
    foundAt,
    equipped,
    courses: new Map(),
    tasks: new Map(),
    todos: new Map(),
    nextTodoOrder: 1,
    thoughts: new Map(),
    thoughtsParked: 0,
    itemsCrafted: 0,
    goalHistory: [],
    frozenWeeks: new Set(),
    declinedWeeks: new Set(),
    reflections: new Map(),
    lookaheadWeeks: new Set(),
    plaques: new Map(),
    lastWelcomeGiftAt: null,
    levelPaid: 1,
    plans: new Map(),
    reviews: new Map(),
    calendars: new Map(),
    settings: { ...DEFAULT_SETTINGS },
    lastEventAt: null,
  };
}

/**
 * Applies one event to the state, in place. Events that do not fit the current
 * state (for example a pause with no session running) are ignored, so a damaged
 * or merged log can never crash the app.
 */
export function applyEvent(state: ProgressState, envelope: EventEnvelope, ctx: CoreContext): void {
  const xp = state.xp;
  applyOne(state, envelope, ctx);
  if (state.xp !== xp) payNewLevels(state, ctx);
}

/**
 * Every new level gives a little Insight. It is worked out from the XP here,
 * with no event of its own, so a log from before levels gave anything pays
 * out the same way when it is read again.
 */
function payNewLevels(state: ProgressState, ctx: CoreContext): void {
  const level = levelInfo(state.xp, ctx.rewards).level;
  if (level <= state.levelPaid) return;
  state.stardust += insightForLevels(state.levelPaid, level, ctx.rewards);
  state.levelPaid = level;
}

function applyOne(state: ProgressState, envelope: EventEnvelope, ctx: CoreContext): void {
  const at = Date.parse(envelope.occurredAt);
  const event = envelope.event;
  state.lastEventAt = at;

  switch (event.type) {
    case "session.started": {
      if (state.active) return;
      const plan = event.planId ? state.plans.get(event.planId) : undefined;
      if (plan && plan.sessionId === null) plan.sessionId = event.sessionId;
      state.active = {
        sessionId: event.sessionId,
        startedAt: at,
        plannedMs: event.plannedMinutes * MINUTE,
        extendedMs: 0,
        pausedAt: null,
        pausedMs: 0,
        plannedStartAt: event.plannedStartAt ? Date.parse(event.plannedStartAt) : null,
        planId: plan ? plan.id : null,
        courseId: event.courseId ?? null,
        taskId: event.taskId ?? null,
        mode: event.mode ?? null,
      };
      if (plan) {
        for (const todo of state.todos.values()) {
          if (todo.planId === plan.id) {
            todo.planId = null;
            if (!todo.done) todo.sessionId = event.sessionId;
          }
        }
      }
      return;
    }
    case "session.paused": {
      const active = matching(state, event.sessionId);
      if (active && active.pausedAt === null) active.pausedAt = at;
      return;
    }
    case "session.resumed": {
      const active = matching(state, event.sessionId);
      if (active && active.pausedAt !== null) {
        active.pausedMs += Math.max(0, at - active.pausedAt);
        active.pausedAt = null;
      }
      return;
    }
    case "session.extended": {
      const active = matching(state, event.sessionId);
      if (active) active.extendedMs += event.minutes * MINUTE;
      return;
    }
    case "session.retargeted": {
      const active = matching(state, event.sessionId);
      if (!active) return;
      active.courseId = event.courseId;
      active.taskId = event.taskId;
      return;
    }
    case "session.abandoned": {
      const active = matching(state, event.sessionId);
      if (!active) return;
      // An abandoned session leaves its plan open, so it can be started again.
      const plan = active.planId ? state.plans.get(active.planId) : undefined;
      if (plan?.sessionId === active.sessionId) plan.sessionId = null;
      for (const todo of state.todos.values()) {
        if (todo.sessionId !== active.sessionId) continue;
        todo.sessionId = null;
        // Back to the plan it came from, so restarting the plan brings it along.
        if (plan && !todo.done) todo.planId = plan.id;
      }
      state.active = null;
      return;
    }
    case "session.completed": {
      const active = matching(state, event.sessionId);
      if (!active) return;
      completeSession(state, active, at, envelope.id, event.distractions, event.focusRating, ctx);
      return;
    }
    case "recall.written": {
      const record = state.sessions.get(event.sessionId);
      if (!record) return;
      record.recallText = event.text;
      record.recallQuestion = event.question?.trim() || null;
      if (record.recallXp === 0 && recallEarnsBonus(event.text, ctx.rewards)) {
        record.recallXp = ctx.rewards.recallBonusXp;
        state.xp += record.recallXp;
      }
      scheduleNote(state, record, ctx);
      return;
    }
    case "session.mode.changed": {
      const active = matching(state, event.sessionId);
      if (active) {
        active.mode = event.mode;
        return;
      }
      const record = state.sessions.get(event.sessionId);
      if (record) record.mode = event.mode;
      return;
    }
    case "review.completed": {
      applyReview(state, event.sessionId, event.remembered, at, ctx);
      return;
    }
    case "session.rated": {
      const record = state.sessions.get(event.sessionId);
      if (record) record.focusRating = event.focusRating;
      return;
    }
    case "course.created": {
      if (state.courses.has(event.courseId)) return;
      state.courses.set(event.courseId, {
        id: event.courseId,
        name: event.name,
        code: event.code ?? null,
        color: currentCourseColor(event.color),
        examDate: event.examDate ?? null,
        archived: false,
        archivedAt: null,
        createdAt: at,
      });
      return;
    }
    case "course.updated": {
      const course = state.courses.get(event.courseId);
      if (!course) return;
      if (event.name !== undefined) course.name = event.name;
      if (event.code !== undefined) course.code = event.code;
      if (event.color !== undefined) course.color = currentCourseColor(event.color);
      if (event.examDate !== undefined) course.examDate = event.examDate;
      return;
    }
    case "course.archived": {
      const course = state.courses.get(event.courseId);
      if (course && !course.archived) {
        course.archived = true;
        course.archivedAt = at;
      }
      return;
    }
    case "course.restored": {
      const course = state.courses.get(event.courseId);
      if (course) {
        course.archived = false;
        course.archivedAt = null;
      }
      return;
    }
    case "task.created": {
      if (state.tasks.has(event.taskId) || !state.courses.has(event.courseId)) return;
      state.tasks.set(event.taskId, {
        id: event.taskId,
        courseId: event.courseId,
        title: event.title,
        nextStep: event.nextStep,
        done: false,
        createdAt: at,
        completedAt: null,
        size: event.size ?? null,
        sessions: event.sessions ?? null,
        dueDay: event.dueDay ?? null,
      });
      state.todos.set(
        firstTodoId(event.taskId),
        newTodo(state, firstTodoId(event.taskId), event.courseId, event.taskId, event.nextStep, at),
      );
      return;
    }
    case "task.updated": {
      const task = state.tasks.get(event.taskId);
      if (!task) return;
      if (event.title !== undefined) task.title = event.title;
      if (event.size !== undefined) task.size = event.size;
      if (event.sessions !== undefined) task.sessions = event.sessions;
      if (event.dueDay !== undefined) task.dueDay = event.dueDay;
      if (event.nextStep !== undefined) {
        // The old "next step" field: change the first to-do, or add one if it is done.
        const first = state.todos.get(firstTodoId(task.id));
        if (first && !first.done) first.text = event.nextStep;
        else
          state.todos.set(
            `${envelope.id}:step`,
            newTodo(state, `${envelope.id}:step`, task.courseId, task.id, event.nextStep, at),
          );
        refreshNextStep(state, task.id);
      }
      return;
    }
    case "task.completed": {
      const task = state.tasks.get(event.taskId);
      if (task && !task.done) {
        task.done = true;
        task.completedAt = at;
      }
      return;
    }
    case "task.reopened": {
      const task = state.tasks.get(event.taskId);
      if (task) {
        task.done = false;
        task.completedAt = null;
      }
      return;
    }
    case "session.planned": {
      if (state.plans.has(event.planId)) return;
      state.plans.set(event.planId, {
        id: event.planId,
        startAt: Date.parse(event.startAt),
        minutes: event.minutes,
        courseId: event.courseId ?? null,
        taskId: event.taskId ?? null,
        cancelled: false,
        sessionId: null,
        ifThen: event.ifThen ?? null,
        blockId: event.blockId ?? null,
      });
      return;
    }
    case "plan.updated": {
      const plan = state.plans.get(event.planId);
      if (!plan || plan.sessionId !== null || plan.cancelled) return;
      if (event.minutes !== undefined) plan.minutes = event.minutes;
      if (event.courseId !== undefined) plan.courseId = event.courseId;
      if (event.taskId !== undefined) plan.taskId = event.taskId;
      if (event.ifThen !== undefined) plan.ifThen = event.ifThen;
      if (event.blockId !== undefined) plan.blockId = event.blockId;
      return;
    }
    case "calendar.added": {
      if (state.calendars.has(event.calendarId)) return;
      state.calendars.set(event.calendarId, {
        id: event.calendarId,
        name: event.name,
        url: event.url,
        addedAt: at,
      });
      return;
    }
    case "calendar.removed": {
      state.calendars.delete(event.calendarId);
      return;
    }
    case "plan.moved": {
      const plan = state.plans.get(event.planId);
      if (plan && plan.sessionId === null) plan.startAt = Date.parse(event.startAt);
      return;
    }
    case "plan.cancelled": {
      const plan = state.plans.get(event.planId);
      if (plan && plan.sessionId === null) plan.cancelled = true;
      return;
    }
    case "settings.changed": {
      state.settings = mergeSettings(state.settings, event.changes);
      // The weekly goal is judged by what it was that week, so its changes are kept.
      if (event.changes.studyDays !== undefined || event.changes.restDay !== undefined) {
        const { studyDays, restDay } = state.settings;
        state.goalHistory.push({ at, studyDays, restDay });
      }
      return;
    }
    case "todo.created": {
      if (state.todos.has(event.todoId) || !state.courses.has(event.courseId)) return;
      const task = event.taskId ? state.tasks.get(event.taskId) : undefined;
      const todo = newTodo(
        state,
        event.todoId,
        event.courseId,
        task ? task.id : null,
        event.text,
        at,
      );
      if (event.planId && openPlanFor(state, event.planId)) todo.planId = event.planId;
      if (event.sessionId && state.active?.sessionId === event.sessionId)
        todo.sessionId = event.sessionId;
      state.todos.set(todo.id, todo);
      if (task) refreshNextStep(state, task.id);
      return;
    }
    case "todo.moved": {
      const todo = state.todos.get(event.todoId);
      if (!todo || !Number.isFinite(event.order)) return;
      const before = todo.taskId;
      if (event.taskId !== undefined) {
        const task = event.taskId ? state.tasks.get(event.taskId) : undefined;
        if (event.taskId && task?.courseId !== todo.courseId) return;
        todo.taskId = task ? task.id : null;
      }
      todo.order = event.order;
      state.nextTodoOrder = Math.max(state.nextTodoOrder, Math.floor(event.order) + 1);
      if (before) refreshNextStep(state, before);
      if (todo.taskId && todo.taskId !== before) refreshNextStep(state, todo.taskId);
      return;
    }
    case "todo.updated": {
      const todo = state.todos.get(event.todoId);
      if (!todo) return;
      todo.text = event.text;
      if (todo.taskId) refreshNextStep(state, todo.taskId);
      return;
    }
    case "todo.completed": {
      const todo = state.todos.get(event.todoId);
      if (!todo || todo.done) return;
      todo.done = true;
      todo.completedAt = at;
      todo.doneInSessionId = event.sessionId ?? todo.sessionId;
      todo.planId = null;
      if (todo.taskId) refreshNextStep(state, todo.taskId);
      return;
    }
    case "todo.reopened": {
      const todo = state.todos.get(event.todoId);
      if (!todo?.done) return;
      todo.done = false;
      todo.completedAt = null;
      todo.doneInSessionId = null;
      if (todo.sessionId !== null && state.active?.sessionId !== todo.sessionId)
        todo.sessionId = null;
      if (todo.taskId) refreshNextStep(state, todo.taskId);
      return;
    }
    case "todo.deleted": {
      const todo = state.todos.get(event.todoId);
      if (!todo) return;
      state.todos.delete(todo.id);
      if (todo.taskId) refreshNextStep(state, todo.taskId);
      return;
    }
    case "todo.assigned": {
      const todo = state.todos.get(event.todoId);
      if (!todo || todo.done) return;
      if (event.planId && openPlanFor(state, event.planId)) {
        todo.planId = event.planId;
        todo.sessionId = null;
      } else if (event.sessionId && state.active?.sessionId === event.sessionId) {
        todo.sessionId = event.sessionId;
        todo.planId = null;
      }
      return;
    }
    case "todo.unassigned": {
      const todo = state.todos.get(event.todoId);
      if (!todo) return;
      todo.planId = null;
      if (!todo.done) todo.sessionId = null;
      return;
    }
    case "crate.opened": {
      const crate = state.crates.find((c) => c.id === event.crateId);
      if (!crate || crate.openedAt !== null) return;
      crate.openedAt = at;
      crate.drops = event.drops;
      let best = event.drops[0]?.rarity ?? "common";
      for (const drop of event.drops) {
        if (drop.itemId) gain(state, drop.itemId, at);
        state.stardust += drop.stardust;
        if (rarityRank(drop.rarity) > rarityRank(best)) best = drop.rarity;
      }
      state.pity = nextPity(state.pity, best);
      return;
    }
    case "item.crafted": {
      state.itemsCrafted += 1;
      state.stardust -= event.cost;
      gain(state, event.itemId, at);
      return;
    }
    case "item.granted": {
      // Checked on every replay: only a signed grant for this installation counts.
      const grant = readGrant(event.grant, ctx.developerKeys ?? DEVELOPER_KEYS);
      if (!grant || grant.installId !== envelope.deviceId) return;
      const item = ctx.catalog.find((i) => i.id === grant.itemId);
      if (!item?.grantOnly || owns(state, item.id)) return;
      gain(state, item.id, at);
      return;
    }
    case "dev.item.given":
    case "dev.item.taken":
    case "dev.crate.added":
    case "dev.stardust.set":
    case "dev.xp.added":
      if (ctx.debug) applyDeveloperEvent(state, event, envelope.id, at);
      return;
    case "item.equipped": {
      const slots = state.equipped[event.mascot];
      if (event.itemId === null) delete slots[event.slot];
      else slots[event.slot] = event.itemId;
      return;
    }
    case "mascot.chosen": {
      state.mascot = event.mascot;
      return;
    }
    case "thought.parked": {
      if (state.thoughts.has(event.thoughtId) || event.text.trim() === "") return;
      state.thoughts.set(event.thoughtId, {
        id: event.thoughtId,
        text: event.text,
        parkedAt: at,
        sessionId: event.sessionId ?? null,
      });
      state.thoughtsParked += 1;
      return;
    }
    case "thought.cleared": {
      state.thoughts.delete(event.thoughtId);
      return;
    }
    case "freeze.used": {
      for (const week of event.weeks) {
        state.frozenWeeks.add(week);
        state.declinedWeeks.delete(week);
      }
      return;
    }
    case "freeze.declined": {
      for (const week of event.weeks)
        if (!state.frozenWeeks.has(week)) state.declinedWeeks.add(week);
      return;
    }
    case "gift.granted": {
      const id = `gift:${event.giftId}`;
      if (state.crates.some((c) => c.id === id)) return;
      state.crates.push({
        id,
        type: event.crateType,
        seed: envelope.id,
        earnedAt: at,
        openedAt: null,
        drops: [],
      });
      if (event.reason === "welcome-back") state.lastWelcomeGiftAt = at;
      return;
    }
    case "reflection.saved": {
      const { week, well, blocked, change } = event;
      state.reflections.set(week, { week, well, blocked, change, savedAt: at });
      return;
    }
    case "lookahead.completed": {
      state.lookaheadWeeks.add(event.week);
      return;
    }
    case "plaque.earned": {
      const have = state.plaques.get(event.plaqueId);
      if (!have || event.tier > have.tier)
        state.plaques.set(event.plaqueId, { tier: event.tier, at });
      // Finishing a set gives its background. It is worked out here rather
      // than stored, since the set plaque that causes it is stored.
      if (event.plaqueId.startsWith("set:")) {
        const setId = event.plaqueId.slice(4);
        for (const item of ctx.catalog) {
          if (item.slot === "background" && item.set === setId && !state.inventory.has(item.id))
            gain(state, item.id, at);
        }
      }
      return;
    }
  }
}

function matching(state: ProgressState, sessionId: string): ActiveSession | null {
  return state.active?.sessionId === sessionId ? state.active : null;
}

function completeSession(
  state: ProgressState,
  active: ActiveSession,
  at: number,
  eventId: string,
  distractions: number,
  focusRating: FocusRating | undefined,
  ctx: CoreContext,
): void {
  // Time past the end is not counted: a session finished late (laptop asleep,
  // app closed) is worth exactly its planned length. Use +5 min to go longer.
  const score = scoreSession(
    {
      focusedMs: Math.min(focusedMs(active, at), targetMs(active)),
      startedAt: active.startedAt,
      plannedStartAt: active.plannedStartAt,
      distractions,
    },
    ctx.rewards,
  );

  state.xp += score.totalXp;
  state.completedSessions += 1;
  state.focusMinutes += score.focusMinutes;
  state.sessions.set(active.sessionId, {
    sessionId: active.sessionId,
    startedAt: active.startedAt,
    endedAt: at,
    plannedMinutes: Math.round(active.plannedMs / MINUTE),
    score,
    distractions,
    recallXp: 0,
    recallText: null,
    recallQuestion: null,
    mode: active.mode ?? null,
    focusRating: focusRating ?? null,
    planId: active.planId,
    courseId: active.courseId,
    taskId: active.taskId,
    todoIds: [...state.todos.values()]
      .filter((t) => t.sessionId === active.sessionId || t.doneInSessionId === active.sessionId)
      .map((t) => t.id),
  });
  // The session is over: unfinished to-dos go back to the course list.
  for (const todo of state.todos.values()) {
    if (todo.sessionId === active.sessionId) todo.sessionId = null;
  }

  if (score.onTime === true) {
    state.onTimeStreak += 1;
    state.bestOnTimeStreak = Math.max(state.bestOnTimeStreak, state.onTimeStreak);
  } else if (score.onTime === false) {
    state.onTimeStreak = 0;
  }

  if (score.qualifies) {
    const day = (ctx.dayKey ?? localDayKey)(active.startedAt);
    const countedToday = state.crateSessionsByDay.get(day) ?? 0;
    if (countedToday < ctx.rewards.maxCrateSessionsPerDay) {
      state.crateSessionsByDay.set(day, countedToday + 1);
      state.crateProgress += 1;
      if (state.crateProgress >= ctx.rewards.studyCrateEvery) {
        state.crateProgress = 0;
        state.crates.push({
          id: `study:${eventId}`,
          type: "study",
          seed: eventId,
          earnedAt: at,
          openedAt: null,
          drops: [],
        });
      }
    }
  }

  state.active = null;
}

/** Builds the state from scratch. Events must be sorted (see compareEvents). */
export function project(events: readonly EventEnvelope[], ctx: CoreContext): ProgressState {
  const state = createInitialState(ctx);
  for (const envelope of events) applyEvent(state, envelope, ctx);
  return state;
}

export function unopenedCrates(state: ProgressState): EarnedCrate[] {
  return state.crates.filter((crate) => crate.openedAt === null);
}

export function owns(state: ProgressState, itemId: string): boolean {
  return (state.inventory.get(itemId) ?? 0) > 0;
}

export function level(state: ProgressState, ctx: CoreContext): LevelInfo {
  return levelInfo(state.xp, ctx.rewards);
}

function newTodo(
  state: ProgressState,
  id: string,
  courseId: string,
  taskId: string | null,
  text: string,
  at: number,
): Todo {
  return {
    id,
    courseId,
    taskId,
    text,
    done: false,
    createdAt: at,
    completedAt: null,
    doneInSessionId: null,
    planId: null,
    sessionId: null,
    order: state.nextTodoOrder++,
  };
}

type DeveloperEvent = Extract<StudyEvent, { type: `dev.${string}` }>;

/** The developer menu's changes, for the debug profile only. */
function applyDeveloperEvent(
  state: ProgressState,
  event: DeveloperEvent,
  eventId: string,
  at: number,
): void {
  switch (event.type) {
    case "dev.item.given":
      state.inventory.set(event.itemId, Math.max(1, state.inventory.get(event.itemId) ?? 0));
      if (!state.foundAt.has(event.itemId)) state.foundAt.set(event.itemId, at);
      return;
    case "dev.item.taken":
      state.inventory.delete(event.itemId);
      state.foundAt.delete(event.itemId);
      for (const slots of Object.values(state.equipped)) {
        for (const slot of Object.keys(slots) as (keyof typeof slots)[]) {
          if (slots[slot] === event.itemId) delete slots[slot];
        }
      }
      return;
    case "dev.crate.added":
      state.crates.push({
        id: event.crateId,
        type: event.crateType,
        seed: eventId,
        earnedAt: at,
        openedAt: null,
        drops: [],
      });
      return;
    case "dev.stardust.set":
      state.stardust = event.amount;
      return;
    case "dev.xp.added":
      state.xp += event.xp;
      return;
  }
}

/** Sorts to-dos by their place in the lists, the oldest first on a tie. */
export function byOrder(a: Todo, b: Todo): number {
  return a.order - b.order || a.createdAt - b.createdAt;
}

/** A plan that has not started or been cancelled. */
export function openPlanFor(state: ProgressState, planId: string): Plan | null {
  const plan = state.plans.get(planId);
  return plan && !plan.cancelled && plan.sessionId === null ? plan : null;
}

/** Keeps `task.nextStep` equal to the task's first open to-do. */
function refreshNextStep(state: ProgressState, taskId: string): void {
  const task = state.tasks.get(taskId);
  if (!task) return;
  let next: Todo | null = null;
  for (const todo of state.todos.values()) {
    if (todo.taskId === taskId && !todo.done && (!next || byOrder(todo, next) < 0)) next = todo;
  }
  task.nextStep = next?.text ?? "";
}

/**
 * Course colours that are no longer offered, and what they show as now. The
 * log keeps the old value; only the projection swaps it.
 */
const RETIRED_COURSE_COLORS: Record<string, string> = {
  "#5B4BD6": "#B897F0",
  "#B35C00": "#F28F29",
  "#2A9D8F": "#53C48E",
  "#8A6D00": "#F28F29",
  "#C2417A": "#C24976",
  "#2F7FD8": "#255EBC",
  "#2F9E6E": "#227702",
  "#B4462E": "#C24976",
};

export function currentCourseColor(color: string): string {
  return RETIRED_COURSE_COLORS[color.toUpperCase()] ?? color;
}
