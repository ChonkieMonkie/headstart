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

// Levels, weeks, plaques, crates and the collection, and what is given out
// after a change (`settle`).

import {
  type CrateType,
  items as catalog,
  type Item,
  type Rank,
  ranks,
  sets,
} from "@headstart/content";
import {
  type CollectionCount,
  type CrateDrop,
  claimGift,
  claimWelcomeGift,
  collectionCount,
  craftItem,
  crateOdds,
  declineFreezes,
  type EarnedCrate,
  earnPlaque,
  giftsDue,
  insightForLevels,
  levelInfo,
  localDayKey,
  type OddsRow,
  oldLevelFor,
  openCrate,
  owns,
  type PityState,
  type PlaqueStanding,
  plaqueStandings,
  plaquesToEarn,
  rankFor,
  type SetProgress,
  setProgress,
  streakFlames,
  unopenedCrates,
  useFreezes,
  type WeekStanding,
  weekStanding,
  welcomeGiftDue,
} from "@headstart/core";
import type { Study } from "../study.svelte.ts";
import { copy } from "./copy.ts";

/** Set once the note about levels going up to 100 has been seen on this computer. */
const LEVELS_100_KEY = "headstart.levels100Seen";

/** A new level to celebrate: several at once show as one. */
export interface LevelUp {
  from: number;
  to: number;
  insight: number;
  /** The new rank, when the level brought one. */
  rank: Rank | null;
}

/** The one-time note after levels went up to 100 (v1.0). */
export interface LevelsRescaled {
  oldLevel: number;
  level: number;
  xp: number;
}

/** A plaque tier earned since the user last looked. */
export interface NewPlaque {
  plaqueId: string;
  tier: number;
}

/** A crate that was just opened, for the reveal screen. */
export interface OpenedCrate {
  crateId: string;
  drops: (CrateDrop & { item: Item | null })[];
  stardust: number;
}

export class Rewards {
  constructor(private readonly study: Study) {}

  /** A level reached since the last celebration, waiting to be shown. */
  levelUp = $state<LevelUp | null>(null);

  /** Shown once on each computer after the update to 100 levels. */
  levelsRescaled = $state<LevelsRescaled | null>(null);

  /** Plaque tiers earned and not looked at yet, oldest first. */
  newPlaques = $state<NewPlaque[]>([]);

  /** The level the user has seen, so only new ones are celebrated. */
  seenLevel = 0;

  #settling = false;

  #weeksCache: { key: string; value: WeekStanding } | null = null;

  #plaquesCache: { key: string; value: PlaqueStanding[] } | null = null;

  /** Where the week stands: study days against the goal, the run of weeks and the freezes. */
  get weeks(): WeekStanding | null {
    const state = this.study.state;
    if (!state) return null;
    const key = `${this.study.version}:${localDayKey(this.study.now)}`;
    if (this.#weeksCache?.key !== key) {
      this.#weeksCache = { key, value: weekStanding(state, this.study.now, this.study.context) };
    }
    return this.#weeksCache.value;
  }

  /** Lit flames on the Streak Chest: weeks met in a row towards the next one (0 to 4). */
  get streakFlames(): number {
    return streakFlames(this.weeks?.run ?? 0);
  }

  /** The odds of a kind of crate, with Epic and Legendary pity counted from your history. */
  oddsFor(type: CrateType): OddsRow[] {
    const state = this.study.state;
    return crateOdds(
      this.study.context.crates.crates[type],
      this.study.context.crates,
      state?.pity ?? { sinceEpic: 0, sinceLegendary: 0 },
    );
  }

  /** Answers the question about missed weeks: use the freezes, or let the run end. */
  async answerFreeze(use: boolean): Promise<void> {
    const now = Date.now();
    if (use) await this.study.run((s, c) => useFreezes(s, c, now));
    else await this.study.run((s, c) => declineFreezes(s, c, now));
  }

  /** The rank that goes with the level, for the sidebar. */
  get rank(): Rank | null {
    return this.study.summary ? rankFor(this.study.summary.level.level, ranks) : null;
  }

  /** Every plaque with its count and tier, in the order they are listed. */
  get plaques(): PlaqueStanding[] {
    const state = this.study.state;
    if (!state) return [];
    const key = `${this.study.version}:${localDayKey(this.study.now)}`;
    if (this.#plaquesCache?.key !== key) {
      this.#plaquesCache = {
        key,
        value: plaqueStandings(state, this.study.now, this.study.context),
      };
    }
    return this.#plaquesCache.value;
  }

  /** The tier held of a plaque made per course or per set (0 or 1). */
  plaqueTier(plaqueId: string): number {
    return this.study.state?.plaques.get(plaqueId)?.tier ?? 0;
  }

  dismissPlaques(): void {
    this.newPlaques = [];
  }

  dismissLevelUp(): void {
    this.levelUp = null;
  }

  dismissLevelsRescaled(): void {
    this.levelsRescaled = null;
    try {
      localStorage.setItem(LEVELS_100_KEY, "1");
    } catch {}
  }

  /**
   * After every change: records plaque tiers that were just reached, gives the
   * welcome-back crate when one is due, and notices a new level. Nothing is
   * shown during a session; it waits for Session complete or Today.
   */
  async settle(): Promise<void> {
    const engine = this.study.engine;
    if (!engine || this.#settling) return;
    this.#settling = true;
    try {
      const now = Date.now();
      if (!engine.state.active && welcomeGiftDue(engine.state, now, engine.context)) {
        await this.study.run((s, c) => claimWelcomeGift(s, c, { giftId: this.study.newId(), now }));
      }
      for (const plaque of plaquesToEarn(engine.state, now, engine.context)) {
        const result = await this.study.run((s, c) => earnPlaque(s, c, { ...plaque, now }));
        if (result.ok) this.newPlaques = [...this.newPlaques, plaque];
      }
      // Crates for habits: a met weekly goal, a run of weeks, a milestone plaque.
      for (const gift of giftsDue(engine.state, now, engine.context)) {
        await this.study.run((s, c) => claimGift(s, c, { giftId: gift.giftId, now }));
      }
    } finally {
      this.#settling = false;
    }
    this.checkLevel();
  }

  /**
   * Levels went from 30 to 100 in v1.0, so an existing user's level number
   * jumps. Instead of a level-up for the jump, a short note says why, once
   * per computer (localStorage). New users never see it.
   */
  noteLevelsRescaled(): void {
    const engine = this.study.engine;
    if (!engine) return;
    let seen = false;
    try {
      seen = localStorage.getItem(LEVELS_100_KEY) !== null;
    } catch {}
    if (seen) return;
    const xp = engine.state.xp;
    const rules = engine.context.rewards;
    const level = levelInfo(xp, rules).level;
    const oldLevel = oldLevelFor(xp, rules);
    if (xp <= 0 || level === oldLevel) {
      try {
        localStorage.setItem(LEVELS_100_KEY, "1");
      } catch {}
      return;
    }
    this.levelsRescaled = { oldLevel, level, xp };
  }

  /** Celebrates a new level once the session and its last screen are out of the way. */
  checkLevel(): void {
    const engine = this.study.engine;
    if (
      !engine ||
      this.study.session.active ||
      this.study.session.completion ||
      this.levelsRescaled
    )
      return;
    const level = levelInfo(engine.state.xp, engine.context.rewards).level;
    if (level <= this.seenLevel) return;
    // A level reached while the card is still open joins it, so the card never shows an old level.
    const from = this.levelUp?.from ?? this.seenLevel;
    const before = rankFor(from, ranks);
    const rank = rankFor(level, ranks);
    this.levelUp = {
      from,
      to: level,
      insight: insightForLevels(from, level, engine.context.rewards),
      rank: rank && rank.id !== before?.id ? rank : null,
    };
    this.seenLevel = level;
  }

  owned(itemId: string): number {
    return this.study.state?.inventory.get(itemId) ?? 0;
  }

  /** Every item there is to find. Grant-only (Exotic) items only once you own them. */
  get catalog(): readonly Item[] {
    const state = this.study.state;
    return catalog.filter((i) => !i.grantOnly || (state !== null && owns(state, i.id)));
  }

  item(id: string | null): Item | null {
    return id ? (catalog.find((i) => i.id === id) ?? null) : null;
  }

  get collection(): CollectionCount {
    const state = this.study.state;
    return state ? collectionCount(state, catalog) : { owned: 0, total: catalog.length };
  }

  get sets(): SetProgress[] {
    const state = this.study.state;
    return state ? setProgress(state, catalog, sets) : [];
  }

  setOf(item: Item): SetProgress | null {
    return this.sets.find((p) => p.set.id === item.set) ?? null;
  }

  get waitingCrates(): EarnedCrate[] {
    const state = this.study.state;
    return state ? unopenedCrates(state) : [];
  }

  get pity(): PityState {
    const pity = this.study.state?.pity;
    return pity ? copy(pity) : { sinceEpic: 0, sinceLegendary: 0 };
  }

  async craft(itemId: string): Promise<string | null> {
    const result = await this.study.run((s, c) => craftItem(s, itemId, c));
    return result.ok ? null : result.reason;
  }

  /** Opens the oldest waiting crate, or the given one. */
  async openCrate(crateId?: string): Promise<OpenedCrate | string> {
    const id = crateId ?? this.waitingCrates[0]?.id;
    if (!id) return "No crate is waiting";
    const result = await this.study.run((s, c) => openCrate(s, id, c));
    if (!result.ok) return result.reason;
    const drops = result.event.drops.map((drop) => ({ ...drop, item: this.item(drop.itemId) }));
    return { crateId: id, drops, stardust: drops.reduce((sum, d) => sum + d.stardust, 0) };
  }
}
