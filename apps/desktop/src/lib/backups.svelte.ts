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

// Copies of the database on this computer: one a day and one before every
// update. Only the real profile is copied, and nothing leaves the computer.

import { localDayKey } from "@headstart/core";
import { backupFiles } from "./shell.ts";

export interface CopySource {
  copyTo(path: string): Promise<void>;
}

export class Backups {
  /** Why the latest copy failed, or null. */
  error = $state<string | null>(null);
  /** The day that has its copy, so the clock only asks once a day. */
  #day = "";
  #source: CopySource | null = null;
  /** Copies are made one at a time. */
  #queue: Promise<unknown> = Promise.resolve();

  /** Starts copying this database. Without a source (in the browser, say) nothing is copied. */
  use(source: CopySource): void {
    this.#source = source;
  }

  get available(): boolean {
    return this.#source !== null;
  }

  /** Makes the day's copy if it has none yet. Cheap to call often. */
  async daily(now = Date.now()): Promise<void> {
    const day = localDayKey(now);
    if (!this.#source || day === this.#day) return;
    this.#day = day;
    await this.#copy(day);
  }

  /** A copy of everything as it was before the update. A failed copy never stops the update. */
  async beforeUpdate(version: string): Promise<void> {
    if (this.#source) await this.#copy(version);
  }

  #copy(label: string): Promise<void> {
    const run = async () => {
      try {
        const path = await backupFiles.start(label);
        if (path) {
          await this.#source?.copyTo(path);
          await backupFiles.finish(label);
        }
        this.error = null;
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error);
      }
    };
    const done = this.#queue.then(run);
    this.#queue = done;
    return done;
  }
}
