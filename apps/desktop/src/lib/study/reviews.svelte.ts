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

// Reviews of recall notes: today's queue, the open dialog and what was skipped.

import { completeReview, type DueReview, localDayKey, reviewsForToday } from "@headstart/core";
import type { Study } from "../study.svelte.ts";

/** Reviews skipped for today: { day, ids }. Only hides them until tomorrow. */
const SKIPPED_KEY = "headstart.reviews.skipped";

/** The reviews being answered, one after another. */
export interface Reviewing {
  queue: string[];
  index: number;
  results: { sessionId: string; remembered: boolean | null }[];
}

export class Reviews {
  constructor(private readonly study: Study) {}

  /** Reviews being answered, or null when the review dialog is closed. */
  reviewing = $state<Reviewing | null>(null);

  /** The session ids skipped since the app opened, and the day they were skipped. */
  #skipped = $state<{ day: string; ids: string[] } | null>(null);

  /** Today's reviews: due notes, soonest exam first, at most ten, without the skipped ones. */
  get reviewsToday(): DueReview[] {
    const state = this.study.state;
    if (!state) return [];
    const today = localDayKey(this.study.now);
    const skipped = new Set(this.skippedOn(today));
    return reviewsForToday(state, today).filter((r) => !skipped.has(r.record.sessionId));
  }

  /** Opens the review dialog for the given notes, or for all of today's. */
  openReviews(sessionIds?: string[]): void {
    const queue = sessionIds ?? this.reviewsToday.map((r) => r.record.sessionId);
    if (queue.length === 0) return;
    this.reviewing = {
      queue,
      index: 0,
      results: queue.map((sessionId) => ({ sessionId, remembered: null })),
    };
  }

  closeReviews(): void {
    this.reviewing = null;
  }

  /** Answers the current review and moves to the next one. */
  async answerReview(remembered: boolean): Promise<string | null> {
    const reviewing = this.reviewing;
    const sessionId = reviewing?.queue[reviewing.index];
    if (!reviewing || !sessionId) return null;
    const result = await this.study.run((s) => completeReview(s, sessionId, remembered));
    if (!result.ok) return result.reason;
    this.reviewing = {
      ...reviewing,
      index: reviewing.index + 1,
      results: reviewing.results.map((r) => (r.sessionId === sessionId ? { ...r, remembered } : r)),
    };
    return null;
  }

  /** Hides the current review until tomorrow, without answering it. */
  skipReview(): void {
    const reviewing = this.reviewing;
    const sessionId = reviewing?.queue[reviewing.index];
    if (!reviewing || !sessionId) return;
    const today = localDayKey(Date.now());
    const ids = [...new Set([...this.skippedOn(today), sessionId])];
    this.#skipped = { day: today, ids };
    try {
      localStorage.setItem(SKIPPED_KEY, JSON.stringify({ day: today, ids }));
    } catch {
      // Private mode or full storage: the skip just lasts until the app closes.
    }
    this.reviewing = { ...reviewing, index: reviewing.index + 1 };
  }

  /** Session ids of the reviews skipped on a day. The next day they are due again. */
  skippedOn(day: string): string[] {
    if (this.#skipped?.day === day) return this.#skipped.ids;
    try {
      const saved = JSON.parse(localStorage.getItem(SKIPPED_KEY) ?? "null") as {
        day: string;
        ids: string[];
      } | null;
      return saved?.day === day ? saved.ids : [];
    } catch {
      return [];
    }
  }
}
