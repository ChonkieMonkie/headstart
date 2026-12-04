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

import { rewardRules as rules } from "@headstart/content";
import { describe, expect, it } from "vitest";
import {
  insightForLevel,
  insightForLevels,
  insightTotalForLevel,
  isOnTime,
  levelInfo,
  oldLevelFor,
  oldRuleInsight,
  recallEarnsBonus,
  scoreSession,
  totalXpForLevel,
  xpToNextLevel,
} from "./rewards.ts";

const MINUTE = 60_000;
const PLAN = Date.UTC(2026, 10, 3, 9, 0);

describe("Insight for levels", () => {
  it("is never less than the rule before v1.0 paid for the same XP", () => {
    for (let xp = 0; xp <= 400_000; xp += 37) {
      const paid = insightTotalForLevel(levelInfo(xp, rules).level, rules);
      expect(paid).toBeGreaterThanOrEqual(oldRuleInsight(xp, rules));
    }
  });

  it("pays something for every level, more as levels get longer", () => {
    expect(insightForLevel(1, rules)).toBe(0);
    for (let level = 2; level <= 120; level++) {
      expect(insightForLevel(level, rules)).toBeGreaterThan(0);
    }
    expect(insightForLevel(100, rules)).toBeGreaterThan(insightForLevel(20, rules));
  });

  it("adds up across levels", () => {
    expect(insightForLevels(1, 10, rules)).toBe(insightTotalForLevel(10, rules));
    expect(insightForLevels(4, 9, rules)).toBe(
      insightTotalForLevel(9, rules) - insightTotalForLevel(4, rules),
    );
    expect(insightForLevels(9, 9, rules)).toBe(0);
  });

  it("knows the level XP had before v1.0", () => {
    expect(oldLevelFor(0, rules)).toBe(1);
    expect(oldLevelFor(99, rules)).toBe(1);
    expect(oldLevelFor(100, rules)).toBe(2);
    expect(oldLevelFor(140_380, rules)).toBe(30);
  });

  it("gives about what old level 30 gave at level 100", () => {
    expect(oldRuleInsight(140_380, rules)).toBe(2900);
    const total = insightTotalForLevel(100, rules);
    expect(total).toBeGreaterThanOrEqual(2900);
    expect(total).toBeLessThan(3000);
  });
});

describe("levels", () => {
  it("follow the 23.1 × n^1.05 curve, rounded to tens", () => {
    expect(xpToNextLevel(1, rules)).toBe(20);
    expect(xpToNextLevel(2, rules)).toBe(50);
    expect(xpToNextLevel(10, rules)).toBe(260);
    expect(xpToNextLevel(99, rules)).toBe(2880);
  });

  it("reach level 100 with the XP that level 30 took before v1.0", () => {
    expect(totalXpForLevel(100, rules)).toBe(140_380);
    expect(levelInfo(140_379, rules).level).toBe(99);
  });

  it("get steadily more expensive", () => {
    for (let l = 1; l < 100; l++) {
      expect(xpToNextLevel(l + 1, rules)).toBeGreaterThan(xpToNextLevel(l, rules));
    }
  });

  it("are computed from total XP", () => {
    expect(levelInfo(0, rules)).toEqual({
      level: 1,
      xpIntoLevel: 0,
      xpForNextLevel: 20,
      totalXp: 0,
    });
    expect(levelInfo(19, rules).level).toBe(1);
    expect(levelInfo(20, rules)).toMatchObject({ level: 2, xpIntoLevel: 0 });
    for (const level of [2, 5, 20, 50]) {
      const total = totalXpForLevel(level, rules);
      expect(levelInfo(total, rules)).toMatchObject({ level, xpIntoLevel: 0 });
      expect(levelInfo(total - 1, rules).level).toBe(level - 1);
    }
  });
});

describe("session XP", () => {
  it("counts starts from 10 minutes early to 5 minutes late as on time", () => {
    expect(isOnTime(PLAN - 10 * MINUTE, PLAN, rules)).toBe(true);
    expect(isOnTime(PLAN + 5 * MINUTE, PLAN, rules)).toBe(true);
    expect(isOnTime(PLAN - 11 * MINUTE, PLAN, rules)).toBe(false);
    expect(isOnTime(PLAN + 6 * MINUTE, PLAN, rules)).toBe(false);
  });

  it("gives 18 XP for a full, on-time, distraction-free session", () => {
    const score = scoreSession(
      { focusedMs: 25 * MINUTE, startedAt: PLAN, plannedStartAt: PLAN, distractions: 0 },
      rules,
    );
    expect(score).toMatchObject({
      baseXp: 10,
      onTimeXp: 5,
      distractionFreeXp: 3,
      totalXp: 18,
      qualifies: true,
    });
  });

  it("leaves out the on-time bonus for unplanned sessions", () => {
    const score = scoreSession(
      { focusedMs: 25 * MINUTE, startedAt: PLAN, plannedStartAt: null, distractions: 2 },
      rules,
    );
    expect(score).toMatchObject({ onTime: null, totalXp: 10, distractionFree: false });
  });

  it("still rewards a short 'just 5 minutes' session, without crate progress", () => {
    const score = scoreSession(
      { focusedMs: 5 * MINUTE, startedAt: PLAN, plannedStartAt: PLAN, distractions: 0 },
      rules,
    );
    expect(score).toMatchObject({ baseXp: 2, onTimeXp: 5, distractionFreeXp: 0, qualifies: false });
  });

  it("only rewards a recall with some real content", () => {
    expect(recallEarnsBonus("   short   ", rules)).toBe(false);
    expect(recallEarnsBonus("Eigenvectors keep their direction.", rules)).toBe(true);
  });
});
