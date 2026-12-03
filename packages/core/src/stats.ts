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

// Statistics computed from the projected state: focus time, on-time starts
// and distractions. Nothing is stored; every number is derived.

import type { WorkMode } from "./events.ts";
import { addDays, daysBetween } from "./reviews.ts";
import { type CoreContext, localDayKey, type ProgressState, type SessionRecord } from "./state.ts";
import { weekOf, weekStanding } from "./weeks.ts";

export interface DayFocus {
  day: string;
  minutes: number;
  sessions: number;
}

export interface CourseFocus {
  courseId: string | null;
  minutes: number;
  sessions: number;
}

export interface StudyStats {
  sessions: number;
  totalMinutes: number;
  todayMinutes: number;
  todaySessions: number;
  /** The last `days` days, oldest first, today last. */
  days: DayFocus[];
  /** Sessions that had a planned start. */
  plannedStarts: number;
  onTimeStarts: number;
  /** Share of planned starts that were on time, or null with none planned. */
  onTimeRate: number | null;
  onTimeStreak: number;
  bestOnTimeStreak: number;
  averageDistractions: number | null;
  /** Share of crate-length sessions without distractions. */
  distractionFreeRate: number | null;
  averageRating: number | null;
  /** Focus per course, most first. Sessions without a course have courseId null. */
  byCourse: CourseFocus[];
}

export interface StatsOptions {
  now: number;
  days?: number;
  dayKey?: (ms: number) => string;
}

/** The keys of the last `count` local days, oldest first. Safe across DST changes. */
export function lastDays(now: number, count: number, dayKey = localDayKey): string[] {
  const days: string[] = [];
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);
  for (let i = 0; i < count; i++) {
    days.unshift(dayKey(cursor.getTime()));
    cursor.setDate(cursor.getDate() - 1);
  }
  return days;
}

const average = (values: number[]) =>
  values.length === 0 ? null : values.reduce((sum, v) => sum + v, 0) / values.length;

export function computeStats(state: ProgressState, options: StatsOptions): StudyStats {
  const dayKey = options.dayKey ?? localDayKey;
  const dayKeys = lastDays(options.now, options.days ?? 7, dayKey);
  const today = dayKey(options.now);
  const perDay = new Map(dayKeys.map((day) => [day, { day, minutes: 0, sessions: 0 }]));
  const perCourse = new Map<string | null, CourseFocus>();
  const records = [...state.sessions.values()];

  let totalMinutes = 0;
  let plannedStarts = 0;
  let onTimeStarts = 0;
  for (const record of records) {
    const minutes = record.score.focusMinutes;
    totalMinutes += minutes;
    const day = perDay.get(dayKey(record.startedAt));
    if (day) {
      day.minutes += minutes;
      day.sessions += 1;
    }
    const course = perCourse.get(record.courseId) ?? {
      courseId: record.courseId,
      minutes: 0,
      sessions: 0,
    };
    course.minutes += minutes;
    course.sessions += 1;
    perCourse.set(record.courseId, course);
    if (record.score.onTime !== null) {
      plannedStarts += 1;
      if (record.score.onTime) onTimeStarts += 1;
    }
  }

  const qualifying = records.filter((r: SessionRecord) => r.score.qualifies);
  const todayStats = perDay.get(today);
  return {
    sessions: records.length,
    totalMinutes,
    todayMinutes: todayStats?.minutes ?? 0,
    todaySessions: todayStats?.sessions ?? 0,
    days: dayKeys.map((day) => perDay.get(day) ?? { day, minutes: 0, sessions: 0 }),
    plannedStarts,
    onTimeStarts,
    onTimeRate: plannedStarts === 0 ? null : onTimeStarts / plannedStarts,
    onTimeStreak: state.onTimeStreak,
    bestOnTimeStreak: state.bestOnTimeStreak,
    averageDistractions: average(records.map((r) => r.distractions)),
    distractionFreeRate:
      qualifying.length === 0
        ? null
        : qualifying.filter((r) => r.score.distractionFree).length / qualifying.length,
    averageRating: average(records.flatMap((r) => (r.focusRating === null ? [] : [r.focusRating]))),
    byCourse: [...perCourse.values()].sort((a, b) => b.minutes - a.minutes),
  };
}

// ─── Stats for a range (M14) ────────────────────────────────────────────────
// Everything on the Stats page, and in both exports, comes from `statsFor`, so
// the screen, the CSV and the PDF can never disagree.

/** The ranges offered on Stats. */
export type StatsPreset = "week" | "month" | "term" | "all" | "custom";

export interface StatsFilter {
  /** Start of the range, inclusive. */
  from: number;
  /** End of the range, exclusive. */
  to: number;
  /** The courses to count, or null for everything (sessions with no course too). */
  courseIds: readonly string[] | null;
  /** Buckets per day or per week. Defaults to days for 35 days or less. */
  grouping?: "day" | "week";
}

export interface CourseShare {
  /** Null for sessions with no course. */
  courseId: string | null;
  minutes: number;
}

export interface StatsBucket {
  /** "YYYY-MM-DD": the day, or the Monday of the week. */
  key: string;
  minutes: number;
  sessions: number;
  /** Minutes per course in this bucket, in the order of `byCourse`. */
  byCourse: CourseShare[];
}

export interface CourseStats {
  courseId: string | null;
  minutes: number;
  sessions: number;
  reviews: number;
  remembered: number;
  examDate: string | null;
}

export interface ModeShare {
  mode: WorkMode | null;
  minutes: number;
}

export interface TaskStats {
  taskId: string;
  courseId: string;
  sessions: number;
  minutes: number;
  /** All the task's to-dos, done and in all, not only those of the range. */
  todosDone: number;
  todosTotal: number;
  lastStudied: number;
  done: boolean;
}

export interface WeekTrend {
  /** The week's Monday. */
  week: string;
  onTimeRate: number | null;
  averageRating: number | null;
  rememberedRate: number | null;
}

export type WeekOutcome = "met" | "missed" | "freeze" | "now";

export interface WeekRow {
  week: string;
  studyDays: number;
  goal: number;
  result: WeekOutcome;
  reflection: boolean;
}

export interface StatsReport {
  from: number;
  to: number;
  /** Buckets are days for a range of 35 days or less, weeks for longer ones. */
  grouping: "day" | "week";
  focusMinutes: number;
  sessions: number;
  plannedStarts: number;
  onTimeStarts: number;
  onTimeRate: number | null;
  ratedSessions: number;
  averageRating: number | null;
  reviews: number;
  remembered: number;
  rememberedRate: number | null;
  /** Sessions long enough to count for crates; distraction-free is judged on these. */
  longSessions: number;
  distractionFree: number;
  distractionFreeRate: number | null;
  averageNudges: number | null;
  /** Weeks in the range: met, all, and the longest run of met weeks (a freeze keeps it). */
  weeksMet: number;
  weeksCounted: number;
  bestRun: number;
  /** The study days asked for in the current week. */
  goalDays: number;
  buckets: StatsBucket[];
  /** Most first; no course (null) last. */
  byCourse: CourseStats[];
  /** Most first, "not picked" (null) last. */
  modes: ModeShare[];
  /** Tasks studied in the range, most sessions first. */
  tasks: TaskStats[];
  /** One row per week of the range. */
  trends: WeekTrend[];
  weeks: WeekRow[];
  reflections: number;
}

/** The latest term start on or before `today`, "YYYY-MM-DD". */
export function termStart(termStarts: readonly string[], today: string): string {
  const year = Number(today.slice(0, 4));
  let best = `${year - 1}-${termStarts[0] ?? "01-01"}`;
  for (const y of [year - 1, year]) {
    for (const md of termStarts) {
      const day = `${y}-${md}`;
      if (day <= today && day > best) best = day;
    }
  }
  return best;
}

/** Local midnight at the start of a "YYYY-MM-DD" day. */
export function startOfDay(day: string): number {
  const [y = 1970, m = 1, d = 1] = day.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** The range of a preset, ending now. "custom" is handled by the caller. */
export function presetRange(
  preset: Exclude<StatsPreset, "custom">,
  state: ProgressState,
  now: number,
  dayKey = localDayKey,
): { from: number; to: number } {
  const today = dayKey(now);
  const to = startOfDay(addDays(today, 1));
  switch (preset) {
    case "week":
      return { from: startOfDay(weekOf(today)), to };
    case "month":
      return { from: startOfDay(`${today.slice(0, 8)}01`), to };
    case "term":
      return { from: startOfDay(termStart(state.settings.termStarts, today)), to };
    case "all": {
      let first = now;
      for (const record of state.sessions.values()) first = Math.min(first, record.startedAt);
      return { from: startOfDay(dayKey(first)), to };
    }
  }
}

/** ISO 8601 week name of a Monday, such as "2026-W49". */
export function isoWeek(monday: string): string {
  const thursday = addDays(monday, 3);
  const year = Number(thursday.slice(0, 4));
  const week = Math.floor(daysBetween(`${year}-01-01`, thursday) / 7) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

const rate = (part: number, whole: number) => (whole === 0 ? null : part / whole);

export function statsFor(
  state: ProgressState,
  filter: StatsFilter,
  ctx: CoreContext,
  now: number,
): StatsReport {
  const dayKey = ctx.dayKey ?? localDayKey;
  const counts = (courseId: string | null) =>
    filter.courseIds === null || (courseId !== null && filter.courseIds.includes(courseId));
  const inRange = (at: number) => at >= filter.from && at < filter.to;

  const records = [...state.sessions.values()]
    .filter((r) => inRange(r.startedAt) && counts(r.courseId))
    .sort((a, b) => a.startedAt - b.startedAt);

  // Reviews done in the range, for the counted courses.
  interface DoneReview {
    at: number;
    courseId: string | null;
    remembered: boolean;
  }
  const reviews: DoneReview[] = [];
  for (const record of state.reviews.values()) {
    if (!counts(record.courseId)) continue;
    for (const entry of record.reviews) {
      if (inRange(entry.at))
        reviews.push({ at: entry.at, courseId: record.courseId, remembered: entry.remembered });
    }
  }

  // Per course, most first, no course last.
  const courses = new Map<string | null, CourseStats>();
  const courseOf = (courseId: string | null): CourseStats => {
    let row = courses.get(courseId);
    if (!row) {
      row = {
        courseId,
        minutes: 0,
        sessions: 0,
        reviews: 0,
        remembered: 0,
        examDate: courseId ? (state.courses.get(courseId)?.examDate ?? null) : null,
      };
      courses.set(courseId, row);
    }
    return row;
  };
  const modes = new Map<WorkMode | null, number>();
  const tasks = new Map<string, TaskStats>();
  let focusMinutes = 0;
  let plannedStarts = 0;
  let onTimeStarts = 0;
  const ratings: number[] = [];
  for (const record of records) {
    const minutes = record.score.focusMinutes;
    focusMinutes += minutes;
    const course = courseOf(record.courseId);
    course.minutes += minutes;
    course.sessions += 1;
    modes.set(record.mode, (modes.get(record.mode) ?? 0) + minutes);
    if (record.score.onTime !== null) {
      plannedStarts += 1;
      if (record.score.onTime) onTimeStarts += 1;
    }
    if (record.focusRating !== null) ratings.push(record.focusRating);
    const task = record.taskId ? state.tasks.get(record.taskId) : undefined;
    if (task) {
      const row = tasks.get(task.id) ?? {
        taskId: task.id,
        courseId: task.courseId,
        sessions: 0,
        minutes: 0,
        todosDone: 0,
        todosTotal: 0,
        lastStudied: 0,
        done: task.done,
      };
      row.sessions += 1;
      row.minutes += minutes;
      row.lastStudied = Math.max(row.lastStudied, record.startedAt);
      tasks.set(task.id, row);
    }
  }
  for (const todo of state.todos.values()) {
    const row = todo.taskId ? tasks.get(todo.taskId) : undefined;
    if (!row) continue;
    row.todosTotal += 1;
    if (todo.done) row.todosDone += 1;
  }
  for (const review of reviews) {
    const course = courseOf(review.courseId);
    course.reviews += 1;
    if (review.remembered) course.remembered += 1;
  }
  const byCourse = [...courses.values()].sort(
    (a, b) =>
      Number(a.courseId === null) - Number(b.courseId === null) ||
      b.minutes - a.minutes ||
      b.reviews - a.reviews,
  );

  // Buckets per day or per week, each split by course in the order of byCourse.
  const firstDay = dayKey(filter.from);
  const lastDay = dayKey(Math.max(filter.from, filter.to - 1));
  const grouping: "day" | "week" =
    filter.grouping ?? (daysBetween(firstDay, lastDay) < 35 ? "day" : "week");
  const bucketKey = (at: number) => (grouping === "day" ? dayKey(at) : weekOf(dayKey(at)));
  const keys: string[] = [];
  const step = grouping === "day" ? 1 : 7;
  for (
    let key = grouping === "day" ? firstDay : weekOf(firstDay);
    key <= lastDay;
    key = addDays(key, step)
  ) {
    keys.push(key);
  }
  const order = byCourse.map((c) => c.courseId);
  const buckets = new Map<string, StatsBucket>(
    keys.map((key) => [
      key,
      {
        key,
        minutes: 0,
        sessions: 0,
        byCourse: order.map((courseId) => ({ courseId, minutes: 0 })),
      },
    ]),
  );
  for (const record of records) {
    const bucket = buckets.get(bucketKey(record.startedAt));
    if (!bucket) continue;
    bucket.minutes += record.score.focusMinutes;
    bucket.sessions += 1;
    const share = bucket.byCourse[order.indexOf(record.courseId)];
    if (share) share.minutes += record.score.focusMinutes;
  }

  // Trends, always per week.
  const weekKeys: string[] = [];
  for (let week = weekOf(firstDay); week <= lastDay; week = addDays(week, 7)) weekKeys.push(week);
  const trends: WeekTrend[] = weekKeys.map((week) => {
    const inWeek = (at: number) => weekOf(dayKey(at)) === week;
    const weekRecords = records.filter((r) => inWeek(r.startedAt));
    const planned = weekRecords.filter((r) => r.score.onTime !== null);
    const rated = weekRecords.flatMap((r) => (r.focusRating === null ? [] : [r.focusRating]));
    const weekReviews = reviews.filter((r) => inWeek(r.at));
    return {
      week,
      onTimeRate: rate(planned.filter((r) => r.score.onTime).length, planned.length),
      averageRating: rated.length === 0 ? null : rated.reduce((a, b) => a + b, 0) / rated.length,
      rememberedRate: rate(weekReviews.filter((r) => r.remembered).length, weekReviews.length),
    };
  });

  // Weeks with the goal met: the habit, for every course.
  const standing = weekStanding(state, now, ctx);
  const allWeeks = [...standing.history, standing.current];
  const weeks: WeekRow[] = allWeeks
    .filter((w) => w.week <= lastDay && addDays(w.week, 7) > firstDay)
    .map((w) => ({
      week: w.week,
      studyDays: w.studyDays,
      goal: w.goal,
      result:
        w.week === standing.current.week && !w.met
          ? "now"
          : w.met
            ? "met"
            : w.frozen
              ? "freeze"
              : "missed",
      reflection: state.reflections.has(w.week),
    }));
  let run = 0;
  let bestRun = 0;
  for (const week of weeks) {
    if (week.result === "met") bestRun = Math.max(bestRun, ++run);
    else if (week.result !== "freeze" && week.result !== "now") run = 0;
  }

  const long = records.filter((r) => r.score.qualifies);
  const distractionFree = long.filter((r) => r.score.distractionFree).length;
  const remembered = reviews.filter((r) => r.remembered).length;
  return {
    from: filter.from,
    to: filter.to,
    grouping,
    focusMinutes,
    sessions: records.length,
    plannedStarts,
    onTimeStarts,
    onTimeRate: rate(onTimeStarts, plannedStarts),
    ratedSessions: ratings.length,
    averageRating:
      ratings.length === 0 ? null : ratings.reduce((a, b) => a + b, 0) / ratings.length,
    reviews: reviews.length,
    remembered,
    rememberedRate: rate(remembered, reviews.length),
    longSessions: long.length,
    distractionFree,
    distractionFreeRate: rate(distractionFree, long.length),
    averageNudges: average(records.map((r) => r.distractions)),
    weeksMet: weeks.filter((w) => w.result === "met").length,
    weeksCounted: weeks.length,
    bestRun,
    goalDays: standing.current.goal,
    buckets: keys.map((key) => buckets.get(key) as StatsBucket),
    byCourse,
    modes: [...modes.entries()]
      .map(([mode, minutes]) => ({ mode, minutes }))
      .sort((a, b) => Number(a.mode === null) - Number(b.mode === null) || b.minutes - a.minutes),
    tasks: [...tasks.values()].sort((a, b) => b.sessions - a.sessions || b.minutes - a.minutes),
    trends,
    weeks,
    reflections: weeks.filter((w) => w.reflection).length,
  };
}
