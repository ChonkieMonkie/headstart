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

// The chosen mascot: what it wears, its mood and what it says.

import { items as catalog, type MascotId, type Slot } from "@headstart/content";
import {
  chooseMascot,
  equipItem,
  localDayKey,
  type ProgressState,
  planToStartNow,
} from "@headstart/core";
import { lookFor, MASCOT_NAMES, type MascotLook, type Mood } from "@headstart/ui";
import { clockTime } from "../format.ts";
import { mascotLine, mascotMood } from "../mascot.ts";
import type { Study } from "../study.svelte.ts";
import { copy } from "./copy.ts";

const MINUTE = 60_000;

export class Buddy {
  constructor(private readonly study: Study) {}

  get mascot(): MascotId | null {
    return this.study.state?.mascot ?? null;
  }

  /** What the chosen mascot looks like with what it has on. */
  get look(): MascotLook | null {
    const state = this.study.state;
    const mascot = state?.mascot;
    return state && mascot ? lookFor(mascot, state.equipped[mascot], catalog) : null;
  }

  equippedOf(mascot: MascotId): Partial<Record<Slot, string>> {
    const equipped = this.study.state?.equipped[mascot];
    return equipped ? copy(equipped) : {};
  }

  /**
   * The mascot's mood. It is read every second during a session, but only
   * changes with the log, the timer state or the minute, so it is worked out
   * once per change.
   */
  get mood(): Mood {
    const state = this.study.state;
    const now = this.study.now;
    const key = `${this.study.version}:${this.study.session.active !== null}:${this.study.session.paused}:${this.study.session.breakTimer !== null}:${this.study.session.completion !== null}:${Math.floor(now / MINUTE)}`;
    if (this.#mood?.key === key) return this.#mood.mood;
    const mood = this.#workOutMood(state, now);
    this.#mood = { key, mood };
    return mood;
  }

  #mood: { key: string; mood: Mood } | null = null;

  #workOutMood(state: ProgressState | null, now: number): Mood {
    const today = localDayKey(now);
    return mascotMood({
      focusing: this.study.session.active !== null,
      paused: this.study.session.paused,
      onBreak: this.study.session.breakTimer !== null,
      justFinished: this.study.session.completion !== null,
      sessionDue:
        state !== null &&
        (planToStartNow(state, now, this.study.context.rewards) !== null ||
          this.study.planning
            .plansOn(today)
            .some((p) => p.status === "missed" && now - p.plan.startAt < 60 * MINUTE)),
      studiedToday: (this.study.stats(1)?.todaySessions ?? 0) > 0,
      hour: new Date(now).getHours(),
    });
  }

  /** What the mascot says on the Today screen and in the tray panel. */
  get mascotLine(): string {
    const mood = this.mood;
    const name = this.mascot ? MASCOT_NAMES[this.mascot] : "Your study buddy";
    const plan = this.study.planning.upNext;
    const task = plan ? this.study.task(plan.taskId) : null;
    const course = plan ? this.study.course(plan.courseId) : null;
    return mascotLine({
      mood,
      name,
      next: task?.title ?? course?.name ?? null,
      nextTime: plan ? clockTime(plan.startAt) : null,
    });
  }

  async chooseMascot(mascot: MascotId): Promise<void> {
    await this.study.run(() => chooseMascot(mascot));
  }

  async equip(mascot: MascotId, slot: Slot, itemId: string | null): Promise<string | null> {
    const result = await this.study.run((s, c) => equipItem(s, mascot, slot, itemId, c));
    return result.ok ? null : result.reason;
  }
}
