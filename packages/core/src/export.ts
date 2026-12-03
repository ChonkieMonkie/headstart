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

// The CSV export: five files that hold everything on the Stats page. The
// sessions, reviews, tasks and weeks files are enough to count every number;
// summary.csv has them ready-made, from the same `statsFor` as the page.
// Recall notes and reflections are left out unless the user asks for them.

import { type CoreContext, localDayKey, type ProgressState } from "./state.ts";
import { isoWeek, type StatsFilter, statsFor } from "./stats.ts";
import { weekOf } from "./weeks.ts";

export interface ExportFile {
  /** A plain file name such as "sessions.csv". */
  name: string;
  text: string;
}

export interface ExportOptions {
  /** Add recall notes and reflection answers, which can be long and private. */
  includeNotes?: boolean;
}

/**
 * One CSV cell. Quoted when needed, and a leading = + - @ is escaped with a
 * quote mark, so a spreadsheet never runs a cell as a formula.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const csv = (rows: (string | number | null | undefined)[][]) =>
  `${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;

const yesNo = (value: boolean | null) => (value === null ? "" : value ? "yes" : "no");
const share = (value: number | null) => (value === null ? "" : value.toFixed(2));

function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** The file name, without extension, for a range: "headstart-2026-08-25-to-2026-12-03". */
export function exportName(filter: StatsFilter, dayKey = localDayKey): string {
  return `headstart-${dayKey(filter.from)}-to-${dayKey(Math.max(filter.from, filter.to - 1))}`;
}

export function exportCsv(
  state: ProgressState,
  filter: StatsFilter,
  ctx: CoreContext,
  now: number,
  options: ExportOptions = {},
): ExportFile[] {
  const dayKey = ctx.dayKey ?? localDayKey;
  const report = statsFor(state, filter, ctx, now);
  const notes = options.includeNotes === true;
  const counts = (courseId: string | null) =>
    filter.courseIds === null || (courseId !== null && filter.courseIds.includes(courseId));
  const inRange = (at: number) => at >= filter.from && at < filter.to;
  const course = (id: string | null) => (id ? state.courses.get(id) : undefined);
  const task = (id: string | null) => (id ? state.tasks.get(id) : undefined);
  const weekName = (at: number) => isoWeek(weekOf(dayKey(at)));

  const records = [...state.sessions.values()]
    .filter((r) => inRange(r.startedAt) && counts(r.courseId))
    .sort((a, b) => a.startedAt - b.startedAt);
  const doneIn = new Map<string, number>();
  for (const todo of state.todos.values()) {
    if (todo.doneInSessionId)
      doneIn.set(todo.doneInSessionId, (doneIn.get(todo.doneInSessionId) ?? 0) + 1);
  }
  const sessions = csv([
    [
      "date",
      "week",
      "start",
      "minutes",
      "course_code",
      "course",
      "task",
      "mode",
      "planned",
      "on_time",
      "focus_rating",
      "nudges",
      "todos_done",
      ...(notes ? ["recall_question", "recall_note"] : []),
    ],
    ...records.map((r) => [
      dayKey(r.startedAt),
      weekName(r.startedAt),
      clock(r.startedAt),
      r.score.focusMinutes,
      course(r.courseId)?.code ?? "",
      course(r.courseId)?.name ?? "",
      task(r.taskId)?.title ?? "",
      r.mode ?? "",
      yesNo(r.planId !== null),
      yesNo(r.score.onTime),
      r.focusRating,
      r.distractions,
      doneIn.get(r.sessionId) ?? 0,
      ...(notes ? [r.recallQuestion ?? "", r.recallText ?? ""] : []),
    ]),
  ]);

  const reviewRows: (string | number)[][] = [];
  for (const record of state.reviews.values()) {
    if (!counts(record.courseId)) continue;
    for (const entry of record.reviews) {
      if (!inRange(entry.at)) continue;
      reviewRows.push([
        entry.at,
        dayKey(entry.at),
        weekName(entry.at),
        course(record.courseId)?.code ?? "",
        task(record.taskId)?.title ?? "",
        record.sessionDay,
        entry.remembered ? "remembered" : "forgot",
        yesNo(entry.due),
      ]);
    }
  }
  reviewRows.sort((a, b) => Number(a[0]) - Number(b[0]));
  const reviews = csv([
    ["date", "week", "course_code", "task", "from_session", "result", "on_due_day"],
    ...reviewRows.map((row) => row.slice(1)),
  ]);

  const tasks = csv([
    [
      "task",
      "course_code",
      "course",
      "sessions",
      "minutes",
      "todos_done",
      "todos_total",
      "last_studied",
      "status",
    ],
    ...report.tasks.map((t) => [
      task(t.taskId)?.title ?? "",
      course(t.courseId)?.code ?? "",
      course(t.courseId)?.name ?? "",
      t.sessions,
      t.minutes,
      t.todosDone,
      t.todosTotal,
      dayKey(t.lastStudied),
      t.done ? "done" : "open",
    ]),
  ]);

  const weeks = csv([
    [
      "week",
      "starts",
      "study_days",
      "goal_days",
      "result",
      "reflection",
      ...(notes ? ["went_well", "got_in_the_way", "change"] : []),
    ],
    ...report.weeks.map((w) => {
      const reflection = state.reflections.get(w.week);
      return [
        isoWeek(w.week),
        w.week,
        w.studyDays,
        w.goal,
        w.result === "now" ? "in progress" : w.result,
        yesNo(w.reflection),
        ...(notes
          ? [reflection?.well ?? "", reflection?.blocked ?? "", reflection?.change ?? ""]
          : []),
      ];
    }),
  ]);

  const summaryRows: (string | number | null)[][] = [
    ["key", "value", "detail", "", "", "", ""],
    ["range", dayKey(filter.from), dayKey(Math.max(filter.from, filter.to - 1))],
    [
      "courses",
      filter.courseIds === null
        ? "all"
        : filter.courseIds.map((id) => course(id)?.code || course(id)?.name || id).join(" "),
    ],
    ["focus_minutes", report.focusMinutes],
    ["sessions", report.sessions],
    ["on_time_rate", share(report.onTimeRate), report.onTimeStarts, report.plannedStarts],
    [
      "focus_rating",
      report.averageRating === null ? "" : report.averageRating.toFixed(1),
      report.ratedSessions,
    ],
    ["remembered_rate", share(report.rememberedRate), report.remembered, report.reviews],
    ["weeks_met", report.weeksMet, report.weeksCounted, "best_run", report.bestRun],
    [
      "distraction_free_rate",
      share(report.distractionFreeRate),
      report.distractionFree,
      report.longSessions,
      "nudges_per_session",
      report.averageNudges === null ? "" : report.averageNudges.toFixed(1),
    ],
    ["reflections", report.reflections],
    ...report.byCourse.map((c) => [
      "course",
      course(c.courseId)?.code ?? "",
      course(c.courseId)?.name ?? "No course",
      c.minutes,
      c.sessions,
      share(c.reviews === 0 ? null : c.remembered / c.reviews),
      c.examDate ?? "",
    ]),
    ...report.modes.map((m) => [
      "mode",
      m.mode ?? "not picked",
      share(report.focusMinutes === 0 ? null : m.minutes / report.focusMinutes),
      m.minutes,
    ]),
  ];
  const summary = csv(summaryRows);

  return [
    { name: "sessions.csv", text: sessions },
    { name: "reviews.csv", text: reviews },
    { name: "tasks.csv", text: tasks },
    { name: "weeks.csv", text: weeks },
    { name: "summary.csv", text: summary },
  ];
}
