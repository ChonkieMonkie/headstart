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

// XP and levels. Rewards favour the behaviours that make studying work:
// starting on time, finishing the session, and recalling what you learned.

import type { Rank, RewardRules } from "@headstart/content";

const MINUTE = 60_000;

/** XP needed to go from `level` to `level + 1` on a curve of base × level ^ exponent, rounded to tens. */
function xpOnCurve(level: number, curve: { base: number; exponent: number }): number {
  const raw = curve.base * level ** curve.exponent;
  return Math.max(10, Math.round(raw / 10) * 10);
}

/** XP needed to go from `level` to `level + 1`. */
export function xpToNextLevel(level: number, rules: RewardRules): number {
  return xpOnCurve(level, rules.level);
}

export interface LevelInfo {
  level: number;
  /** XP earned inside the current level. */
  xpIntoLevel: number;
  /** XP the current level needs in total. */
  xpForNextLevel: number;
  totalXp: number;
}

export function levelInfo(totalXp: number, rules: RewardRules): LevelInfo {
  let level = 1;
  let remaining = Math.max(0, totalXp);
  let needed = xpToNextLevel(level, rules);
  while (remaining >= needed) {
    remaining -= needed;
    level += 1;
    needed = xpToNextLevel(level, rules);
  }
  return { level, xpIntoLevel: remaining, xpForNextLevel: needed, totalXp: Math.max(0, totalXp) };
}

// Insight for levels.
//
// Before v1.0 there were 30 levels, and reaching level n paid base + perLevel × n
// Insight. v1.0 has 100 levels over the same XP. To keep every balance at least
// what it was, Insight still follows the old curve: the old payments are spread
// evenly over the XP of each old level, and reaching a new level pays what that
// spread reaches at the *end* of the new level. So for any XP, the Insight paid
// is never less than the old rule paid for the same XP (tested), and it grows in
// step with the XP a level takes. Everything is worked out from XP, so old logs
// need no migration.

interface InsightTable {
  /** XP at which each old level starts (index = old level). */
  oldStart: number[];
  /** Insight paid in total on reaching each old level. */
  oldTotal: number[];
  /** Insight paid in total on reaching each new level (index = level). */
  total: number[];
}

const insightTables = new WeakMap<RewardRules, InsightTable>();

function insightTable(rules: RewardRules, upTo: number): InsightTable {
  let table = insightTables.get(rules);
  if (!table) {
    table = { oldStart: [0, 0], oldTotal: [0, 0], total: [0, 0] };
    insightTables.set(rules, table);
  }
  const { oldStart, oldTotal, total } = table;
  const { base, perLevel, oldLevel } = rules.levelInsight;
  const at = (list: number[], i: number) => list[i] ?? 0;
  while (total.length <= upTo) {
    const level = total.length;
    const end = totalXpForLevel(level + 1, rules);
    // Extend the old curve until it passes the end of this new level.
    while (at(oldStart, oldStart.length - 1) <= end) {
      const k = oldStart.length;
      oldStart.push(at(oldStart, k - 1) + xpOnCurve(k - 1, oldLevel));
      oldTotal.push(at(oldTotal, k - 1) + base + perLevel * k);
    }
    let k = 1;
    while (at(oldStart, k + 1) <= end) k++;
    const from = at(oldStart, k);
    const share = (end - from) / (at(oldStart, k + 1) - from);
    const spread = at(oldTotal, k) + share * (at(oldTotal, k + 1) - at(oldTotal, k));
    // Never less than the level before, even where rounding meets a flat stretch.
    total.push(Math.max(at(total, level - 1), Math.ceil(spread - 1e-9)));
  }
  return table;
}

/** Insight paid in total for reaching `level` (none for level 1). */
export function insightTotalForLevel(level: number, rules: RewardRules): number {
  if (level <= 1) return 0;
  return insightTable(rules, level).total[level] ?? 0;
}

/** Insight given for reaching `level`. */
export function insightForLevel(level: number, rules: RewardRules): number {
  return insightTotalForLevel(level, rules) - insightTotalForLevel(level - 1, rules);
}

/** Insight for every level from `from` (not counted) up to `to`. */
export function insightForLevels(from: number, to: number, rules: RewardRules): number {
  if (to <= from) return 0;
  return insightTotalForLevel(to, rules) - insightTotalForLevel(from, rules);
}

/** The level `totalXp` was on the curve before v1.0 (30 levels), for the note after the update. */
export function oldLevelFor(totalXp: number, rules: RewardRules): number {
  const curve = rules.levelInsight.oldLevel;
  let level = 1;
  let remaining = Math.max(0, totalXp);
  while (remaining >= xpOnCurve(level, curve)) {
    remaining -= xpOnCurve(level, curve);
    level += 1;
  }
  return level;
}

/** What the rule before v1.0 paid in total for `totalXp` (for tests and checks). */
export function oldRuleInsight(totalXp: number, rules: RewardRules): number {
  const { base, perLevel, oldLevel } = rules.levelInsight;
  let level = 1;
  let remaining = Math.max(0, totalXp);
  let paid = 0;
  while (remaining >= xpOnCurve(level, oldLevel)) {
    remaining -= xpOnCurve(level, oldLevel);
    level += 1;
    paid += base + perLevel * level;
  }
  return paid;
}

/** The rank a level has: the highest one that starts at or below it. */
export function rankFor(level: number, ranks: readonly Rank[]): Rank | null {
  let found: Rank | null = null;
  for (const rank of ranks) if (rank.level <= level) found = rank;
  return found;
}

/** Total XP needed to reach `level` from zero. */
export function totalXpForLevel(level: number, rules: RewardRules): number {
  let total = 0;
  for (let l = 1; l < level; l++) total += xpToNextLevel(l, rules);
  return total;
}

/** Whether a start counts as on time compared with the plan. */
export function isOnTime(startedAt: number, plannedStartAt: number, rules: RewardRules): boolean {
  const { early, late } = rules.onTimeWindowMinutes;
  return (
    startedAt >= plannedStartAt - early * MINUTE && startedAt <= plannedStartAt + late * MINUTE
  );
}

export interface SessionScore {
  focusMinutes: number;
  baseXp: number;
  /** Null when the session was not planned, so "on time" does not apply. */
  onTime: boolean | null;
  onTimeXp: number;
  distractionFree: boolean;
  distractionFreeXp: number;
  /** Long enough to count toward crates and the distraction-free bonus. */
  qualifies: boolean;
  totalXp: number;
}

export interface SessionInput {
  focusedMs: number;
  startedAt: number;
  plannedStartAt: number | null;
  distractions: number;
}

export function scoreSession(input: SessionInput, rules: RewardRules): SessionScore {
  const focusMinutes = Math.floor(input.focusedMs / MINUTE);
  const qualifies = focusMinutes >= rules.minMinutesForCrate;
  const baseXp = Math.round(focusMinutes * rules.xpPerFocusMinute);
  const onTime =
    input.plannedStartAt === null ? null : isOnTime(input.startedAt, input.plannedStartAt, rules);
  const onTimeXp = onTime ? rules.onTimeBonusXp : 0;
  const distractionFree = qualifies && input.distractions === 0;
  const distractionFreeXp = distractionFree ? rules.distractionFreeBonusXp : 0;
  return {
    focusMinutes,
    baseXp,
    onTime,
    onTimeXp,
    distractionFree,
    distractionFreeXp,
    qualifies,
    totalXp: baseXp + onTimeXp + distractionFreeXp,
  };
}

/** A recall earns its bonus once it has some real content. */
export function recallEarnsBonus(text: string, rules: RewardRules): boolean {
  return text.trim().length >= rules.minRecallChars;
}
