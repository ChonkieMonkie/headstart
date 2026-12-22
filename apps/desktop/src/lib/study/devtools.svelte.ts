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

// Tools for testing the app during development. See packages/core/src/developer.ts.

import { items as catalog, type Item } from "@headstart/content";
import {
  type CommandResult,
  type CoreContext,
  claimGrant,
  type DeveloperToken,
  defaultContext,
  owns,
  type ProgressState,
  readGrant,
  type StudyEvent,
  simulateStudy,
} from "@headstart/core";
import { type Profile, saveClockOffset, saveProfile } from "../debug-clock.ts";
import type { SqliteEventStore } from "../storage/sqlite.ts";
import type { Study } from "../study.svelte.ts";

const MINUTE = 60_000;

export class DevTools {
  constructor(private readonly study: Study) {}

  /** The developer token for this installation, if there is a valid one. */
  developer = $state<DeveloperToken | null>(null);

  /** "debug" is a separate database the developer menu can change freely. */
  profile = $state<Profile>("real");

  installId = "";

  debugStore: SqliteEventStore | null = null;

  /** How far the debug profile's clock is ahead of the computer's. */
  offset = 0;

  /** The shell (tray timer, notifications) keeps the computer's own time. */
  toShell(ms: number): number {
    return ms - this.offset;
  }

  get clockOffset(): number {
    return this.offset;
  }

  /** Why the profile or clock cannot change now, or null. */
  #devBusy(): string | null {
    return this.study.session.active ||
      this.study.session.breakTimer ||
      this.study.session.breakPending
      ? "Finish the session and break first"
      : null;
  }

  /** Opens the app again on the other profile. */
  switchProfile(profile: Profile): string | null {
    if (!this.developer) return "Needs a developer token";
    const busy = this.#devBusy();
    if (busy) return busy;
    saveProfile(profile);
    location.reload();
    return null;
  }

  /** Runs a developer command against the debug profile. */
  async dev<E extends StudyEvent>(
    command: (state: ProgressState, ctx: CoreContext) => CommandResult<E>,
  ): Promise<string | null> {
    if (this.profile !== "debug") return "Only in the debug profile";
    const result = await this.study.run(command);
    return result.ok ? null : result.reason;
  }

  /** Moves the debug profile's clock and opens the app again. */
  jumpClock(ms: number | null): string | null {
    if (this.profile !== "debug") return "Only in the debug profile";
    const busy = this.#devBusy();
    if (busy) return busy;
    saveClockOffset(ms === null ? 0 : this.offset + ms);
    location.reload();
    return null;
  }

  /** Adds a simulated week of studying, ending now, to the debug profile. */
  async simulateWeek(): Promise<string | null> {
    if (this.profile !== "debug" || !this.debugStore)
      return "Only in the debug profile on the desktop";
    const busy = this.#devBusy();
    if (busy) return busy;
    const start = new Date(Date.now() - 7 * 24 * 60 * MINUTE);
    start.setHours(0, 0, 0, 0);
    await simulateStudy({
      ctx: defaultContext,
      seed: this.study.newId(),
      weeks: 1,
      sessionsPerDay: [1, 4],
      start,
      store: this.debugStore,
      deviceId: `simulation-${this.study.newId()}`,
      openCrates: false,
    });
    location.reload();
    return null;
  }

  /** Empties the debug profile and resets its clock. The real profile is never touched. */
  async resetDebugProfile(): Promise<string | null> {
    if (this.profile !== "debug") return "Only in the debug profile";
    const busy = this.#devBusy();
    if (busy) return busy;
    await this.debugStore?.clearDebugProfile();
    saveClockOffset(0);
    location.reload();
    return null;
  }

  /** The developer items in the token that this profile does not have yet. */
  get unclaimedGrants(): Item[] {
    const state = this.study.state;
    if (!state || !this.developer || this.profile !== "real") return [];
    return this.developer.grants
      .map((grant) => readGrant(grant))
      .filter(
        (grant) =>
          grant !== null && grant.installId === this.installId && !owns(state, grant.itemId),
      )
      .map((grant) => catalog.find((i) => i.id === grant?.itemId))
      .filter((item): item is Item => item !== undefined);
  }

  /** Claims every grant in the token for the real profile. Returns the items received. */
  async claimDeveloperGrants(): Promise<{ items: Item[]; error: string | null }> {
    if (!this.developer || this.profile !== "real")
      return { items: [], error: "Only in the real profile" };
    const items: Item[] = [];
    for (const grant of this.developer.grants) {
      const result = await this.study.run((s, c) => claimGrant(s, grant, c, this.installId));
      if (!result.ok) continue;
      const id = readGrant(grant)?.itemId;
      const item = catalog.find((i) => i.id === id);
      if (item) items.push(item);
    }
    return { items, error: items.length === 0 ? "Nothing new to claim" : null };
  }
}
