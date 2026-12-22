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

import { items } from "@headstart/content";
import {
  createCourse,
  createTask,
  localDayKey,
  MemoryEventStore,
  planSession,
} from "@headstart/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Study } from "./study.svelte.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

let study: Study;

/** Lets the clock run, with everything it sets off finished. */
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

async function course(): Promise<void> {
  const made = await study.run((s) =>
    createCourse(s, { courseId: "c1", name: "Linear algebra", color: "#5B4BD6" }),
  );
  expect(made).toMatchObject({ ok: true });
  await study.run((s) =>
    createTask(s, { taskId: "t1", courseId: "c1", title: "Problem set 3", nextStep: "Do 3.1" }),
  );
}

/** One whole session, with its last screen saved and its break skipped. */
async function session(minutes = 25): Promise<void> {
  await study.session.start({ minutes });
  await pass(minutes * MINUTE + 1000);
  study.session.dismissCompletion();
  study.session.skipBreak();
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 2, 9, 0));
  study = new Study();
  await study.open();
});

afterEach(() => {
  study.close();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("a session", () => {
  it("runs, pauses, resumes and finishes by itself", async () => {
    await study.session.start({ minutes: 25 });
    expect(study.session.active?.plannedMs).toBe(25 * MINUTE);
    await pass(10 * MINUTE);
    await study.session.pause();
    await pass(30 * MINUTE);
    expect(study.session.paused).toBe(true);
    expect(study.session.remaining).toBe(15 * MINUTE);
    await study.session.togglePause();
    await pass(14 * MINUTE);
    expect(study.session.completion).toBeNull();
    await pass(MINUTE + 1000);
    expect(study.session.active).toBeNull();
    expect(study.session.completion?.focusMinutes).toBe(25);
    expect(study.summary?.sessions).toBe(1);
  });

  it("saves nothing when it ends within a minute", async () => {
    await study.session.start({ minutes: 25 });
    await pass(30_000);
    await study.session.end();
    expect(study.session.active).toBeNull();
    expect(study.session.completion).toBeNull();
    expect(study.summary?.sessions).toBe(0);
    expect(study.notice).toContain("under a minute");
  });

  it("keeps the time spent when it ends early", async () => {
    await study.session.start({ minutes: 25 });
    await pass(12 * MINUTE);
    await study.session.end();
    expect(study.session.completion?.focusMinutes).toBe(12);
  });

  it("starts the break when the notes are done, and offers the next session after it", async () => {
    await study.session.start({ minutes: 25 });
    await pass(25 * MINUTE + 1000);
    await pass(3 * MINUTE);
    expect(study.session.breakTimer).toBeNull();
    study.session.dismissCompletion();
    expect(study.session.breakTimer?.minutes).toBe(5);
    await pass(5 * MINUTE + 1000);
    expect(study.session.breakTimer).toBeNull();
    expect(study.session.breakOver).toBe(true);
    study.session.doneForToday();
    expect(study.session.breakOver).toBe(false);
  });

  it("gives a long break after the fourth session in a row", async () => {
    for (let i = 0; i < 3; i++) await session();
    await study.session.start({ minutes: 25 });
    await pass(25 * MINUTE + 1000);
    expect(study.session.breakPending).toMatchObject({ minutes: 15, long: true });
  });

  it("carries out the plan for its task and brings the next step", async () => {
    await course();
    await study.run((s) =>
      planSession(s, { planId: "p1", startAt: new Date(), minutes: 50, taskId: "t1" }),
    );
    await study.session.startTask("t1");
    expect(study.session.active).toMatchObject({
      planId: "p1",
      taskId: "t1",
      plannedMs: 50 * MINUTE,
    });
    expect(study.session.sessionTodos.map((t) => t.text)).toEqual(["Do 3.1"]);
  });

  it("saves the notes, the ticked to-dos and the next one", async () => {
    await course();
    await study.session.startTask("t1");
    await pass(25 * MINUTE + 1000);
    const done = new Set(study.session.completion?.todos.map((t) => t.id));
    const reason = await study.session.saveCompletion({
      recall: "Row reduction keeps the solution set the same.",
      rating: 4,
      done,
      nextTodo: "Do 3.2",
      taskDone: false,
    });
    expect(reason).toBeNull();
    expect(study.session.completion).toBeNull();
    expect(study.recallsOf("c1")).toHaveLength(1);
    expect(study.planning.todosOf("c1").map((t) => t.text)).toEqual(["Do 3.2"]);
    expect(study.session.breakTimer).not.toBeNull();
  });
});

describe("a change that cannot be saved", () => {
  const full = () => {
    vi.spyOn(MemoryEventStore.prototype, "append").mockRejectedValue(new Error("disk full"));
  };

  it("tells the user and changes nothing", async () => {
    full();
    await study.session.start({ minutes: 25 });
    expect(study.session.active).toBeNull();
    expect(study.saveError).toBe("disk full");
    expect(study.notice).toBe("Could not save. Try again.");
  });

  it("keeps the session running until its end can be saved", async () => {
    await study.session.start({ minutes: 25 });
    full();
    await pass(26 * MINUTE);
    expect(study.session.active).not.toBeNull();
    expect(study.saveError).toBe("disk full");
    vi.restoreAllMocks();
    await pass(2000);
    expect(study.session.active).toBeNull();
    expect(study.session.completion?.focusMinutes).toBeGreaterThanOrEqual(25);
  });

  it("lets the last screen say so, and stays on it", async () => {
    await study.session.start({ minutes: 25 });
    await pass(25 * MINUTE + 1000);
    full();
    const notes = { recall: "Some notes", rating: 3, done: new Set<string>(), nextTodo: "" };
    await expect(study.session.saveCompletion({ ...notes, taskDone: false })).rejects.toThrow(
      "disk full",
    );
    expect(study.session.completion).not.toBeNull();
  });
});

describe("rewards", () => {
  it("gives a crate for every third session, which opens once", async () => {
    for (let i = 0; i < 3; i++) await session();
    const [crate] = study.rewards.waitingCrates;
    expect(crate?.type).toBe("study");
    const opened = await study.rewards.openCrate(crate?.id);
    if (typeof opened === "string") throw new Error(opened);
    expect(opened.drops.length).toBeGreaterThan(0);
    expect(study.rewards.owned(opened.drops[0]?.itemId ?? "")).toBeGreaterThan(0);
    expect(await study.rewards.openCrate(crate?.id)).toBe("That crate is already open");
  });

  it("puts on what is owned, and only that", async () => {
    await study.buddy.chooseMascot("inky");
    const starter = items.find((i) => i.starter && (!i.fits || i.fits.includes("inky")));
    const other = items.find((i) => !i.starter && !i.grantOnly && !i.fits);
    if (!starter || !other) throw new Error("no items");
    expect(await study.buddy.equip("inky", starter.slot, starter.id)).toBeNull();
    expect(study.buddy.equippedOf("inky")[starter.slot]).toBe(starter.id);
    expect(await study.buddy.equip("inky", other.slot, other.id)).not.toBeNull();
  });

  it("shows a new level only after the last screen is closed", async () => {
    for (let i = 0; i < 8 && !study.rewards.levelUp; i++) {
      await study.session.start({ minutes: 50 });
      await pass(50 * MINUTE + 1000);
      expect(study.rewards.levelUp).toBeNull();
      study.session.dismissCompletion();
      study.session.skipBreak();
    }
    expect(study.rewards.levelUp?.to).toBeGreaterThan(1);
  });
});

describe("reviews skipped for today", () => {
  it("come back the next day, also when the app stays open", async () => {
    await course();
    await study.session.start({ taskId: "t1", minutes: 25 });
    await pass(25 * MINUTE + 1000);
    await study.session.saveCompletion({
      recall: "Row reduction keeps the solution set the same.",
      rating: null,
      done: new Set(),
      nextTodo: "",
      taskDone: false,
    });
    study.session.doneForToday();
    await pass(2 * DAY);
    expect(study.reviews.reviewsToday).toHaveLength(1);
    study.reviews.openReviews();
    study.reviews.skipReview();
    expect(study.reviews.reviewsToday).toHaveLength(0);
    const day = localDayKey(study.now);
    await pass(DAY);
    expect(localDayKey(study.now)).not.toBe(day);
    expect(study.reviews.reviewsToday).toHaveLength(1);
  });
});
