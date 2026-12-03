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

// M14: plans started at the right time only, sessions drawn where they really
// happened, archived courses that come back, term starts, and Stats with its
// CSV export from one function.

import { describe, expect, it } from "vitest";
import {
  archiveCourse,
  changeSettings,
  completeSession,
  completeTodo,
  createCourse,
  createTask,
  createTodo,
  planSession,
  restoreCourse,
  setSessionMode,
  startSession,
  writeRecall,
} from "./commands.ts";
import { StudyEngine } from "./engine.ts";
import { csvCell, exportCsv, exportName } from "./export.ts";
import { defaultContext } from "./index.ts";
import { groupBlocks, movedSlots, plansOn } from "./planner.ts";
import { isMonthDay } from "./settings.ts";
import { isoWeek, presetRange, statsFor, termStart } from "./stats.ts";
import { MemoryEventStore } from "./store.ts";

const day = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

async function setup() {
  let now = day(1, 8);
  const engine = await StudyEngine.open(
    new MemoryEventStore(),
    { deviceId: "test", now: () => new Date(now) },
    defaultContext,
  );
  const run = async (command: Parameters<StudyEngine["run"]>[0]) => {
    const result = await engine.run(command);
    if (!result.ok) throw new Error(result.reason);
    return result;
  };
  await run((s) =>
    createCourse(s, { courseId: "la", name: "Linear algebra", code: "MA1041", color: "#255EBC" }),
  );
  await run((s) =>
    createCourse(s, { courseId: "me", name: "Mechanics", code: "FY1102", color: "#F28F29" }),
  );
  await run((s) =>
    createTask(s, { taskId: "t1", courseId: "la", title: "Old exam", nextStep: "Problem 1" }),
  );
  return {
    engine,
    run,
    set: (ms: number) => {
      now = ms;
      return ms;
    },
    get now() {
      return now;
    },
  };
}

describe("starting a planned session", () => {
  it("refuses a plan on another day or more than 30 minutes ahead", async () => {
    const { engine, run, set } = await setup();
    await run((s) =>
      planSession(s, { planId: "far", startAt: new Date(day(3, 10)), minutes: 25, taskId: "t1" }),
    );
    await run((s) =>
      planSession(s, { planId: "later", startAt: new Date(day(1, 11)), minutes: 25 }),
    );
    const now = set(day(1, 9));
    for (const planId of ["far", "later"]) {
      const result = startSession(engine.state, {
        sessionId: "s",
        plannedMinutes: 25,
        planId,
        now,
      });
      expect(result).toEqual({ ok: false, reason: "That session is planned for later" });
    }
    // The same day, adopted from its task (no on-time scoring), is allowed.
    expect(
      startSession(engine.state, {
        sessionId: "s",
        plannedMinutes: 25,
        planId: "later",
        adoptPlan: true,
        now,
      }).ok,
    ).toBe(true);
    // Within 30 minutes of its slot it can be started.
    expect(
      startSession(engine.state, {
        sessionId: "s",
        plannedMinutes: 25,
        planId: "later",
        now: day(1, 10, 35),
      }).ok,
    ).toBe(true);
  });
});

describe("sessions done at another time than planned", () => {
  it("are drawn where they happened, with the old slot as an outline", async () => {
    const { engine, run, set } = await setup();
    await run((s) =>
      planSession(s, { planId: "p1", startAt: new Date(day(1, 9)), minutes: 25, taskId: "t1" }),
    );
    set(day(1, 19));
    await run((s) =>
      startSession(s, { sessionId: "s1", plannedMinutes: 25, planId: "p1", adoptPlan: true }),
    );
    set(day(1, 19, 25));
    await run((s) => completeSession(s));
    const [view] = plansOn(engine.state, "2026-12-01", day(1, 20));
    expect(view).toMatchObject({ status: "done", start: day(1, 19), end: day(1, 19, 25) });
    expect(view?.movedFrom).toBe(day(1, 9));
    expect(movedSlots(engine.state, "2026-12-01", day(1, 20)).map((m) => m.start)).toEqual([
      day(1, 9),
    ]);
  });

  it("stays in its slot when started on time, and moves when done early the same day", async () => {
    const { engine, run, set } = await setup();
    await run((s) => planSession(s, { planId: "a", startAt: new Date(day(1, 9)), minutes: 25 }));
    await run((s) => planSession(s, { planId: "b", startAt: new Date(day(1, 15)), minutes: 25 }));
    set(day(1, 9, 2));
    await run((s) => startSession(s, { sessionId: "s1", plannedMinutes: 25, planId: "a" }));
    set(day(1, 9, 27));
    await run((s) => completeSession(s));
    set(day(1, 10));
    await run((s) =>
      startSession(s, { sessionId: "s2", plannedMinutes: 25, planId: "b", adoptPlan: true }),
    );
    set(day(1, 10, 25));
    await run((s) => completeSession(s));
    const views = plansOn(engine.state, "2026-12-01", day(1, 11));
    expect(views.map((v) => [v.plan.id, v.movedFrom])).toEqual([
      ["a", null],
      ["b", day(1, 15)],
    ]);
  });

  it("leaves a block when only one of its sessions moved", async () => {
    const { engine, run, set } = await setup();
    for (const [planId, h, m] of [
      ["x", 9, 0],
      ["y", 9, 30],
    ] as const) {
      await run((s) =>
        planSession(s, { planId, startAt: new Date(day(1, h, m)), minutes: 25, blockId: "blk" }),
      );
    }
    set(day(1, 9));
    await run((s) => startSession(s, { sessionId: "s1", plannedMinutes: 25, planId: "x" }));
    set(day(1, 9, 25));
    await run((s) => completeSession(s));
    set(day(1, 18));
    await run((s) =>
      startSession(s, { sessionId: "s2", plannedMinutes: 25, planId: "y", adoptPlan: true }),
    );
    set(day(1, 18, 25));
    await run((s) => completeSession(s));
    const blocks = groupBlocks(plansOn(engine.state, "2026-12-01", day(1, 19)));
    expect(blocks.map((b) => [b.views.map((v) => v.plan.id), b.start])).toEqual([
      [["x"], day(1, 9)],
      [["y"], day(1, 18)],
    ]);
  });
});

describe("archived courses", () => {
  it("come back with Restore, and only an archived course can", async () => {
    const { engine, run } = await setup();
    expect(restoreCourse(engine.state, "la")).toEqual({
      ok: false,
      reason: "That course is not archived",
    });
    await run((s) => archiveCourse(s, "la"));
    expect(engine.state.courses.get("la")).toMatchObject({ archived: true, archivedAt: day(1, 8) });
    await run((s) => restoreCourse(s, "la"));
    expect(engine.state.courses.get("la")).toMatchObject({ archived: false, archivedAt: null });
    expect(engine.state.tasks.get("t1")?.courseId).toBe("la");
  });
});

describe("term starts", () => {
  it("defaults to 15 January and 25 August, and finds the term of a day", async () => {
    const { engine, run } = await setup();
    expect(engine.state.settings.termStarts).toEqual(["01-15", "08-25"]);
    expect(termStart(["01-15", "08-25"], "2026-12-03")).toBe("2026-08-25");
    expect(termStart(["01-15", "08-25"], "2027-01-10")).toBe("2026-08-25");
    expect(termStart(["01-15", "08-25"], "2027-01-15")).toBe("2027-01-15");
    await run((s) => changeSettings(s, { termStarts: ["09-01", "01-20"], termStartsSet: true }));
    expect(engine.state.settings.termStarts).toEqual(["01-20", "09-01"]);
    expect(changeSettings(engine.state, { termStarts: ["02-30"] }).ok).toBe(false);
    expect(changeSettings(engine.state, { termStarts: [] }).ok).toBe(false);
    expect([isMonthDay("02-29"), isMonthDay("13-01"), isMonthDay("8-25")]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("gives the range of this term", async () => {
    const { engine } = await setup();
    const range = presetRange("term", engine.state, day(3, 12));
    expect(new Date(range.from)).toEqual(new Date(2026, 7, 25));
    expect(new Date(range.to)).toEqual(new Date(2026, 11, 4));
    expect(isoWeek("2026-11-30")).toBe("2026-W49");
    expect(isoWeek("2026-12-28")).toBe("2026-W53");
  });
});

describe("statsFor and the CSV export", () => {
  async function studied() {
    const setupResult = await setup();
    const { run, set } = setupResult;
    let n = 0;
    const session = async (start: number, opts: { courseId?: string; taskId?: string } = {}) => {
      set(start);
      const sessionId = `s${++n}`;
      await run((s) => startSession(s, { sessionId, plannedMinutes: 25, ...opts }));
      set(start + 25 * 60_000);
      await run((s) => completeSession(s, { distractions: n % 2, focusRating: 4 }));
      return sessionId;
    };
    await run((s) =>
      createTodo(s, { todoId: "td1", courseId: "la", taskId: "t1", text: "Problem 2" }),
    );
    const s1 = await session(day(1, 9), { taskId: "t1" });
    await run((s) => setSessionMode(s, s1, "test"));
    await run((s) => writeRecall(s, s1, "=SUM(A1) is how the eigenvalue trick works, roughly"));
    await run((s) => completeTodo(s, "t1:first"));
    await session(day(2, 9), { courseId: "me" });
    await session(day(2, 14));
    return setupResult;
  }

  it("counts sessions, courses, modes and tasks in the range, and follows the course filter", async () => {
    const { engine } = await studied();
    const filter = { from: day(1, 0), to: day(4, 0), courseIds: null };
    const report = statsFor(engine.state, filter, defaultContext, day(3, 12));
    expect(report).toMatchObject({
      grouping: "day",
      focusMinutes: 75,
      sessions: 3,
      ratedSessions: 3,
    });
    expect(report.byCourse.map((c) => [c.courseId, c.minutes])).toEqual([
      ["la", 25],
      ["me", 25],
      [null, 25],
    ]);
    expect(report.buckets.map((b) => [b.key, b.minutes])).toEqual([
      ["2026-12-01", 25],
      ["2026-12-02", 50],
      ["2026-12-03", 0],
    ]);
    expect(report.modes).toEqual([
      { mode: "test", minutes: 25 },
      { mode: null, minutes: 50 },
    ]);
    expect(report.tasks).toMatchObject([
      { taskId: "t1", sessions: 1, todosDone: 1, todosTotal: 2 },
    ]);
    const onlyLa = statsFor(
      engine.state,
      { ...filter, courseIds: ["la"] },
      defaultContext,
      day(3, 12),
    );
    expect([onlyLa.sessions, onlyLa.byCourse.length]).toEqual([1, 1]);
  });

  it("writes five files that match the page, without notes unless asked", async () => {
    const { engine } = await studied();
    const filter = { from: day(1, 0), to: day(4, 0), courseIds: null };
    const files = exportCsv(engine.state, filter, defaultContext, day(3, 12));
    expect(files.map((f) => f.name)).toEqual([
      "sessions.csv",
      "reviews.csv",
      "tasks.csv",
      "weeks.csv",
      "summary.csv",
    ]);
    const sessions = files[0]?.text.trim().split("\r\n") ?? [];
    expect(sessions[0]).toBe(
      "date,week,start,minutes,course_code,course,task,mode,planned,on_time,focus_rating,nudges,todos_done",
    );
    expect(sessions[1]).toBe(
      "2026-12-01,2026-W49,09:00,25,MA1041,Linear algebra,Old exam,test,no,,4,1,0",
    );
    expect(sessions).toHaveLength(4);
    expect(files.some((f) => f.text.includes("SUM"))).toBe(false);
    const withNotes = exportCsv(engine.state, filter, defaultContext, day(3, 12), {
      includeNotes: true,
    });
    expect(withNotes[0]?.text).toContain("'=SUM(A1) is how");
    expect(files[4]?.text).toContain("focus_minutes,75");
    expect(exportName(filter)).toBe("headstart-2026-12-01-to-2026-12-03");
  });

  it("escapes cells a spreadsheet would run", () => {
    expect([csvCell("=1+1"), csvCell('a,"b"'), csvCell(-3), csvCell(null)]).toEqual([
      "'=1+1",
      '"a,""b"""',
      "-3",
      "",
    ]);
  });
});
