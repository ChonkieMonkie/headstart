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

// Checks content files when they load, so a typo in JSON fails loudly in tests
// and CI instead of quietly breaking crates in the app.

import {
  type BackgroundArt,
  type ContentPack,
  CRATE_TYPES,
  type CrateRules,
  ITEM_RARITIES,
  type Item,
  type ItemSet,
  MASCOTS,
  PLAQUE_GROUPS,
  PLAQUE_METRICS,
  type PlaqueDef,
  RARITIES,
  type Rank,
  type RarityTable,
  type RewardRules,
  type ShapeTables,
  SKIN_ANIMATIONS,
  SKIN_PATTERNS,
  type SkinArt,
  SLOTS,
  WEAR_SHAPES,
  WEAR_SLOTS,
  type WearArt,
  type WearSlot,
} from "./types.ts";

export class ContentError extends Error {
  override name = "ContentError";
}

type Json = Record<string, unknown>;

function fail(where: string, message: string): never {
  throw new ContentError(`${where}: ${message}`);
}

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function oneOf<T extends string>(value: unknown, options: readonly T[], where: string): T {
  if (typeof value !== "string" || !(options as readonly string[]).includes(value)) {
    fail(where, `expected one of ${options.join(", ")}, got ${JSON.stringify(value)}`);
  }
  return value as T;
}

function nonNegative(value: unknown, where: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    fail(where, `expected a number ≥ 0, got ${JSON.stringify(value)}`);
  }
  return value;
}

function rarityTable(value: unknown, where: string): RarityTable {
  if (!isObject(value)) fail(where, "expected an object with one number per rarity");
  const table = {} as RarityTable;
  for (const rarity of RARITIES) table[rarity] = nonNegative(value[rarity], `${where}.${rarity}`);
  return table;
}

const ID_PATTERN = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

function color(value: unknown, where: string): string {
  if (typeof value !== "string" || !HEX_COLOR.test(value)) {
    fail(where, `expected a "#RRGGBB" colour, got ${JSON.stringify(value)}`);
  }
  return value;
}

function text(value: unknown, where: string): string {
  if (typeof value !== "string" || value.trim() === "") fail(where, "expected some text");
  return value;
}

function skinArt(value: unknown, where: string): SkinArt {
  if (!isObject(value)) fail(where, "expected skin colours");
  const art: SkinArt = {
    body: color(value.body, `${where}.body`),
    shade: color(value.shade, `${where}.shade`),
    accent: color(value.accent, `${where}.accent`),
  };
  for (const key of ["light", "cream", "limb", "spot"] as const) {
    if (value[key] !== undefined) art[key] = color(value[key], `${where}.${key}`);
  }
  if (art.light === undefined && art.cream === undefined) {
    fail(where, "needs a light or a cream colour");
  }
  if (value.pattern !== undefined) {
    art.pattern = oneOf(value.pattern, SKIN_PATTERNS, `${where}.pattern`);
  }
  if (value.animation !== undefined) {
    art.animation = oneOf(value.animation, SKIN_ANIMATIONS, `${where}.animation`);
  }
  return art;
}

function backgroundArt(
  value: unknown,
  scenes: Record<string, number>,
  where: string,
): BackgroundArt {
  if (!isObject(value)) fail(where, "expected { scene, colors }");
  const scene = oneOf(value.scene, Object.keys(scenes), `${where}.scene`);
  const colors = value.colors;
  const count = scenes[scene] ?? 0;
  if (!Array.isArray(colors) || colors.length !== count) {
    fail(`${where}.colors`, `${scene} takes exactly ${count} colours`);
  }
  return { scene, colors: colors.map((c, i) => color(c, `${where}.colors[${i}]`)) };
}

function wearArt(value: unknown, shapes: Record<string, number>, where: string): WearArt {
  if (!isObject(value)) fail(where, "expected { shape, colors }");
  const shape = oneOf(value.shape, Object.keys(shapes), `${where}.shape`);
  const colors = value.colors;
  const count = shapes[shape] ?? 0;
  if (!Array.isArray(colors) || colors.length !== count) {
    fail(`${where}.colors`, `${shape} takes exactly ${count} colours`);
  }
  return { shape, colors: colors.map((c, i) => color(c, `${where}.colors[${i}]`)) };
}

export function validateSets(value: unknown): ItemSet[] {
  if (!Array.isArray(value)) fail("sets", "expected an array");
  const seen = new Set<string>();
  return value.map((raw, index) => {
    const where = `sets[${index}]`;
    if (!isObject(raw)) fail(where, "expected an object");
    const id = raw.id;
    if (typeof id !== "string" || !ID_PATTERN.test(id)) fail(where, "id must be lowercase");
    if (seen.has(id)) fail(where, `duplicate id "${id}"`);
    seen.add(id);
    return {
      id,
      name: text(raw.name, `sets.${id}.name`),
      description: text(raw.description, `sets.${id}.description`),
      tint: color(raw.tint, `sets.${id}.tint`),
      color: color(raw.color, `sets.${id}.color`),
    };
  });
}

/** Checks the catalogue. With `sets`, every item's set must be one of them. */
/** The base shapes plus the shapes and scenes the packs add. A shape may be defined only once. */
export function mergeShapes(packs: readonly ContentPack[]): ShapeTables {
  const wear: Record<WearSlot, Record<string, number>> = {
    head: { ...WEAR_SHAPES.head },
    face: { ...WEAR_SHAPES.face },
    outfit: { ...WEAR_SHAPES.outfit },
    held: { ...WEAR_SHAPES.held },
    aura: { ...WEAR_SHAPES.aura },
  };
  const scenes: Record<string, number> = {};
  packs.forEach((pack, index) => {
    for (const slot of WEAR_SLOTS) {
      for (const [shape, count] of Object.entries(pack.shapes?.[slot] ?? {})) {
        if (shape in wear[slot])
          fail(`packs[${index}].shapes.${slot}`, `"${shape}" is defined twice`);
        if (!Number.isInteger(count) || count < 1 || count > 4)
          fail(`packs[${index}].shapes.${slot}.${shape}`, "takes 1 to 4 colours");
        wear[slot][shape] = count;
      }
    }
    for (const [scene, count] of Object.entries(pack.scenes ?? {})) {
      if (scene in scenes) fail(`packs[${index}].scenes`, `"${scene}" is defined twice`);
      scenes[scene] = count;
    }
  });
  return { wear, scenes };
}

const BASE_SHAPES: ShapeTables = mergeShapes([]);

/**
 * The base items followed by every pack's new items. A pack item marked
 * `"rework": true` instead redraws the base item with the same id, in place:
 * ids are permanent, so an old item can get a new look but never disappear.
 */
export function catalogWithPacks(
  base: readonly unknown[],
  packs: readonly ContentPack[],
): unknown[] {
  const out = [...base];
  const index = new Map<unknown, number>();
  out.forEach((raw, i) => {
    if (isObject(raw)) index.set(raw.id, i);
  });
  for (const pack of packs) {
    for (const raw of pack.items) {
      if (isObject(raw) && raw.rework === true) {
        const at = index.get(raw.id);
        if (at === undefined)
          fail(`packs.${String(raw.id)}`, "a rework must redraw an existing item");
        const { rework: _, ...item } = raw;
        out[at] = item;
      } else out.push(raw);
    }
  }
  return out;
}

export function validateItems(
  value: unknown,
  sets?: readonly ItemSet[],
  shapes: ShapeTables = BASE_SHAPES,
): Item[] {
  if (!Array.isArray(value)) fail("items", "expected an array");
  const seen = new Set<string>();
  const starterSkins = new Set<string>();

  return value.map((raw, index) => {
    const where = `items[${index}]`;
    if (!isObject(raw)) fail(where, "expected an object");
    const id = raw.id;
    if (typeof id !== "string" || !ID_PATTERN.test(id))
      fail(where, "id must be lowercase, dot or dash separated");
    if (seen.has(id)) fail(where, `duplicate id "${id}"`);
    seen.add(id);
    if (typeof raw.name !== "string" || raw.name.trim() === "")
      fail(`items.${id}`, "name is required");

    const slot = oneOf(raw.slot, SLOTS, `items.${id}.slot`);
    const item: Item = {
      id,
      name: raw.name,
      slot,
      rarity: oneOf(raw.rarity, ITEM_RARITIES, `items.${id}.rarity`),
      art:
        slot === "skin"
          ? skinArt(raw.art, `items.${id}.art`)
          : slot === "background"
            ? backgroundArt(raw.art, shapes.scenes, `items.${id}.art`)
            : wearArt(raw.art, shapes.wear[slot], `items.${id}.art`),
    };
    if (raw.description !== undefined) {
      item.description = text(raw.description, `items.${id}.description`);
    }
    if (raw.fits !== undefined) {
      if (!Array.isArray(raw.fits) || raw.fits.length === 0)
        fail(`items.${id}.fits`, "expected a non-empty list");
      item.fits = raw.fits.map((m, i) => oneOf(m, MASCOTS, `items.${id}.fits[${i}]`));
    }
    for (const key of ["set", "season"] as const) {
      const v = raw[key];
      if (v !== undefined) {
        if (typeof v !== "string" || v === "") fail(`items.${id}.${key}`, "expected a string");
        item[key] = v;
      }
    }
    for (const key of [
      "animated",
      "starter",
      "craftable",
      "dropsFromCrates",
      "grantOnly",
    ] as const) {
      const v = raw[key];
      if (v !== undefined) {
        if (typeof v !== "boolean") fail(`items.${id}.${key}`, "expected true or false");
        item[key] = v;
      }
    }
    if (item.set !== undefined && sets && !sets.some((set) => set.id === item.set)) {
      fail(`items.${id}.set`, `unknown set "${item.set}"`);
    }
    // Exotic and grant-only go together, and such items can never be rolled or crafted.
    if ((item.rarity === "exotic") !== (item.grantOnly === true)) {
      fail(`items.${id}`, "Exotic items, and only those, are grant-only");
    }
    if (
      item.grantOnly &&
      (item.craftable === true || item.dropsFromCrates === true || item.set || item.season)
    ) {
      fail(`items.${id}`, "a grant-only item cannot drop, be crafted or belong to a set or season");
    }
    if (item.slot === "skin" && item.fits?.length !== 1) {
      fail(`items.${id}`, "a skin must fit exactly one mascot");
    }
    if (item.slot === "background") {
      // Given for finishing its set, never rolled or crafted.
      if (!item.set) fail(`items.${id}`, "a background belongs to a set");
      if (item.fits) fail(`items.${id}`, "a background fits every mascot");
      item.dropsFromCrates = false;
      item.craftable = false;
    }
    if (item.starter) {
      if (item.slot !== "skin") fail(`items.${id}`, "only skins can be starters");
      const mascot = item.fits?.[0] ?? "";
      if (starterSkins.has(mascot)) fail(`items.${id}`, `${mascot} already has a starter skin`);
      starterSkins.add(mascot);
    }
    return item;
  });
}

export function validateCrateRules(value: unknown): CrateRules {
  if (!isObject(value)) fail("crates", "expected an object");
  const cratesRaw = value.crates;
  if (!isObject(cratesRaw)) fail("crates.crates", "expected an object");

  const crates = {} as CrateRules["crates"];
  for (const type of CRATE_TYPES) {
    const where = `crates.${type}`;
    const raw = cratesRaw[type];
    if (!isObject(raw)) fail(where, "missing crate definition");
    if (raw.type !== type) fail(where, `type must be "${type}"`);
    if (typeof raw.name !== "string" || raw.name === "") fail(where, "name is required");
    const items = raw.items;
    if (typeof items !== "number" || !Number.isInteger(items) || items < 1)
      fail(where, "items must be a whole number ≥ 1");
    const odds = rarityTable(raw.odds, `${where}.odds`);
    const total = RARITIES.reduce((sum, r) => sum + odds[r], 0);
    if (Math.abs(total - 100) > 1e-9) fail(`${where}.odds`, `must add up to 100, got ${total}`);
    crates[type] = {
      type,
      name: raw.name,
      items,
      odds,
      pool: oneOf(raw.pool, ["standard", "seasonal"] as const, `${where}.pool`),
    };
    if (raw.guaranteedMinRarity !== undefined) {
      crates[type].guaranteedMinRarity = oneOf(
        raw.guaranteedMinRarity,
        RARITIES,
        `${where}.guaranteedMinRarity`,
      );
    }
  }

  const pity = value.pity;
  if (!isObject(pity)) fail("crates.pity", "expected { epic, legendary }");
  const epic = nonNegative(pity.epic, "crates.pity.epic");
  const legendary = nonNegative(pity.legendary, "crates.pity.legendary");
  if (!Number.isInteger(epic) || !Number.isInteger(legendary) || epic < 1 || legendary < epic) {
    fail("crates.pity", "expected whole numbers with 1 ≤ epic ≤ legendary");
  }

  return {
    crates,
    pity: { epic, legendary },
    duplicateStardust: rarityTable(value.duplicateStardust, "crates.duplicateStardust"),
    craftCost: rarityTable(value.craftCost, "crates.craftCost"),
  };
}

export function validateRewardRules(value: unknown): RewardRules {
  if (!isObject(value)) fail("rewards", "expected an object");
  const window = value.onTimeWindowMinutes;
  const level = value.level;
  const { levelInsight, freeze, welcomeBack } = value;
  if (!isObject(window)) fail("rewards.onTimeWindowMinutes", "expected { early, late }");
  if (!isObject(level)) fail("rewards.level", "expected { base, exponent }");
  if (!isObject(levelInsight))
    fail("rewards.levelInsight", "expected { base, perLevel, oldLevel }");
  const oldLevel = levelInsight.oldLevel;
  if (!isObject(oldLevel)) fail("rewards.levelInsight.oldLevel", "expected { base, exponent }");
  if (!isObject(freeze)) fail("rewards.freeze", "expected { everyWeeks, max }");
  if (!isObject(welcomeBack)) fail("rewards.welcomeBack", "expected { daysAway, giftEveryDays }");

  const whole = (v: unknown, where: string) => {
    const n = nonNegative(v, where);
    if (!Number.isInteger(n)) fail(where, "expected a whole number");
    return n;
  };

  const rules: RewardRules = {
    xpPerFocusMinute: nonNegative(value.xpPerFocusMinute, "rewards.xpPerFocusMinute"),
    onTimeBonusXp: whole(value.onTimeBonusXp, "rewards.onTimeBonusXp"),
    recallBonusXp: whole(value.recallBonusXp, "rewards.recallBonusXp"),
    reviewXp: whole(value.reviewXp, "rewards.reviewXp"),
    distractionFreeBonusXp: whole(value.distractionFreeBonusXp, "rewards.distractionFreeBonusXp"),
    onTimeWindowMinutes: {
      early: whole(window.early, "rewards.onTimeWindowMinutes.early"),
      late: whole(window.late, "rewards.onTimeWindowMinutes.late"),
    },
    minRecallChars: whole(value.minRecallChars, "rewards.minRecallChars"),
    minMinutesForCrate: whole(value.minMinutesForCrate, "rewards.minMinutesForCrate"),
    studyCrateEvery: whole(value.studyCrateEvery, "rewards.studyCrateEvery"),
    maxCrateSessionsPerDay: whole(value.maxCrateSessionsPerDay, "rewards.maxCrateSessionsPerDay"),
    level: {
      base: nonNegative(level.base, "rewards.level.base"),
      exponent: nonNegative(level.exponent, "rewards.level.exponent"),
    },
    levelInsight: {
      base: whole(levelInsight.base, "rewards.levelInsight.base"),
      perLevel: whole(levelInsight.perLevel, "rewards.levelInsight.perLevel"),
      oldLevel: {
        base: nonNegative(oldLevel.base, "rewards.levelInsight.oldLevel.base"),
        exponent: nonNegative(oldLevel.exponent, "rewards.levelInsight.oldLevel.exponent"),
      },
    },
    freeze: {
      everyWeeks: whole(freeze.everyWeeks, "rewards.freeze.everyWeeks"),
      max: whole(freeze.max, "rewards.freeze.max"),
    },
    welcomeBack: {
      daysAway: whole(welcomeBack.daysAway, "rewards.welcomeBack.daysAway"),
      giftEveryDays: whole(welcomeBack.giftEveryDays, "rewards.welcomeBack.giftEveryDays"),
    },
  };
  if (rules.studyCrateEvery < 1) fail("rewards.studyCrateEvery", "must be at least 1");
  if (rules.level.base <= 0) fail("rewards.level.base", "must be greater than 0");
  if (rules.freeze.everyWeeks < 1) fail("rewards.freeze.everyWeeks", "must be at least 1");
  if (rules.welcomeBack.daysAway < 1) fail("rewards.welcomeBack.daysAway", "must be at least 1");
  return rules;
}

/** Ranks, lowest first. The first one starts at level 1, and the levels rise. */
export function validateRanks(value: unknown): Rank[] {
  if (!Array.isArray(value) || value.length === 0) fail("ranks", "expected a list of ranks");
  const ranks: Rank[] = [];
  const ids = new Set<string>();
  value.forEach((raw, i) => {
    const where = `ranks[${i}]`;
    if (!isObject(raw)) fail(where, "expected an object");
    const rank: Rank = {
      id: text(raw.id, `${where}.id`),
      name: text(raw.name, `${where}.name`),
      level: nonNegative(raw.level, `${where}.level`),
    };
    if (ids.has(rank.id)) fail(where, `duplicate id "${rank.id}"`);
    ids.add(rank.id);
    const before = ranks[ranks.length - 1];
    if (!Number.isInteger(rank.level)) fail(`${where}.level`, "expected a whole number");
    if (before ? rank.level <= before.level : rank.level !== 1) {
      fail(`${where}.level`, "the first rank starts at level 1 and each rank is higher");
    }
    ranks.push(rank);
  });
  return ranks;
}

/** How many tiers a plaque that grows has. One-time plaques have a single one. */
export const PLAQUE_TIERS = 5;

export function validatePlaques(value: unknown): PlaqueDef[] {
  if (!Array.isArray(value)) fail("plaques", "expected a list of plaques");
  const ids = new Set<string>();
  return value.map((raw, i) => {
    const where = `plaques[${i}]`;
    if (!isObject(raw)) fail(where, "expected an object");
    const id = text(raw.id, `${where}.id`);
    if (ids.has(id)) fail(where, `duplicate id "${id}"`);
    ids.add(id);
    // A colon marks the ids made for each course and set, so shipped ids never have one.
    if (id.includes(":")) fail(`${where}.id`, "must not contain a colon");
    if (
      !Array.isArray(raw.tiers) ||
      (raw.tiers.length !== 1 && raw.tiers.length !== PLAQUE_TIERS)
    ) {
      fail(`${where}.tiers`, `expected 1 or ${PLAQUE_TIERS} numbers`);
    }
    const tiers = raw.tiers.map((n, t) => {
      const count = nonNegative(n, `${where}.tiers[${t}]`);
      if (!Number.isInteger(count) || count < 1)
        fail(`${where}.tiers[${t}]`, "expected a whole number of 1 or more");
      return count;
    });
    if (tiers.some((n, t) => t > 0 && n <= (tiers[t - 1] ?? 0)))
      fail(`${where}.tiers`, "each tier must need more than the one before");
    const what = text(raw.what, `${where}.what`);
    if (tiers.length > 1 && !what.includes("{n}"))
      fail(`${where}.what`, 'a plaque with tiers needs "{n}"');
    const plaque: PlaqueDef = {
      id,
      name: text(raw.name, `${where}.name`),
      group: oneOf(raw.group, PLAQUE_GROUPS, `${where}.group`),
      icon: text(raw.icon, `${where}.icon`),
      metric: oneOf(raw.metric, PLAQUE_METRICS, `${where}.metric`),
      what,
      tiers,
    };
    if (raw.whatOne !== undefined) plaque.whatOne = text(raw.whatOne, `${where}.whatOne`);
    if (raw.secret === true) plaque.secret = true;
    return plaque;
  });
}
