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

// M15 (v1.0): a log written by v0.2.0 still opens and gives the same progress,
// and the move to 100 levels takes nothing away.

import { ranks } from "@headstart/content";
import { describe, expect, it } from "vitest";
import { StudyEngine } from "./engine.ts";
import type { EventEnvelope } from "./events.ts";
import fixtureJson from "./fixtures/v0.2.0-log.json" with { type: "json" };
import { defaultContext } from "./index.ts";
import {
  insightTotalForLevel,
  levelInfo,
  oldLevelFor,
  oldRuleInsight,
  rankFor,
  totalXpForLevel,
} from "./rewards.ts";
import { MemoryEventStore } from "./store.ts";

interface Fixture {
  events: EventEnvelope[];
  expected: {
    xp: number;
    stardust: number;
    oldLevel: number;
    completedSessions: number;
    focusMinutes: number;
    inventory: Record<string, number>;
    equipped: Record<string, Record<string, string>>;
    courses: { id: string; name: string; archived: boolean }[];
    tasks: { id: string; title: string; done: boolean }[];
    todos: { id: string; text: string; done: boolean }[];
    cratesOpened: number;
    bestOnTimeStreak: number;
  };
}

// Written by v0.2.0's own core (docs/internal/tools/v020-log/gen-log.ts).
const fixture = fixtureJson as unknown as Fixture;

async function openOld() {
  return StudyEngine.open(
    new MemoryEventStore(fixture.events),
    { deviceId: "v1-mac" },
    defaultContext,
  );
}

describe("a log from v0.2.0", () => {
  it("opens and gives the same sessions, XP, items and outfit", async () => {
    const { state } = await openOld();
    const want = fixture.expected;
    expect(fixture.events.length).toBeGreaterThan(200);
    expect(state.xp).toBe(want.xp);
    expect(state.completedSessions).toBe(want.completedSessions);
    expect(state.focusMinutes).toBe(want.focusMinutes);
    expect(state.bestOnTimeStreak).toBe(want.bestOnTimeStreak);
    expect(
      Object.fromEntries([...state.inventory].filter(([id]) => id in want.inventory).sort()),
    ).toEqual(want.inventory);
    for (const id of Object.keys(want.inventory)) expect(state.foundAt.has(id)).toBe(true);
    expect(state.equipped.maple).toEqual(want.equipped.maple);
    expect(state.crates.filter((c) => c.openedAt !== null)).toHaveLength(want.cratesOpened);
  });

  it("keeps its courses, tasks and to-dos", async () => {
    const { state } = await openOld();
    for (const course of fixture.expected.courses) {
      expect(state.courses.get(course.id)).toMatchObject(course);
    }
    for (const task of fixture.expected.tasks) expect(state.tasks.get(task.id)).toMatchObject(task);
    for (const todo of fixture.expected.todos) expect(state.todos.get(todo.id)).toMatchObject(todo);
  });

  it("never has less Insight than before, and the old level maps to a higher one", async () => {
    const { state } = await openOld();
    const rules = defaultContext.rewards;
    expect(state.stardust).toBeGreaterThanOrEqual(fixture.expected.stardust);
    expect(oldLevelFor(state.xp, rules)).toBe(fixture.expected.oldLevel);
    expect(levelInfo(state.xp, rules).level).toBeGreaterThanOrEqual(fixture.expected.oldLevel);
  });
});

describe("levels up to 100", () => {
  const rules = defaultContext.rewards;

  it("puts Legend at level 100 and the ranks at the agreed levels", () => {
    expect(ranks.map((r) => r.level)).toEqual([1, 5, 10, 20, 30, 40, 50, 60, 80, 100]);
    expect(rankFor(100, ranks)?.id).toBe("legend");
    expect(rankFor(99, ranks)?.id).toBe("grandmaster");
  });

  it("never gives anyone a lower rank than the old levels did", () => {
    const oldRankLevels = [1, 3, 5, 8, 11, 14, 17, 20, 25, 30];
    for (let xp = 0; xp <= 160_000; xp += 53) {
      const oldLevel = oldLevelFor(xp, rules);
      const oldRank = oldRankLevels.filter((l) => l <= oldLevel).length;
      const newRank = ranks.filter((r) => r.level <= levelInfo(xp, rules).level).length;
      expect(newRank).toBeGreaterThanOrEqual(oldRank);
    }
  });

  it("reaches level 100 with today's level 30 XP, and pays at least the old Insight there", () => {
    expect(totalXpForLevel(100, rules)).toBe(140_380);
    expect(insightTotalForLevel(100, rules)).toBeGreaterThanOrEqual(oldRuleInsight(140_380, rules));
  });
});
