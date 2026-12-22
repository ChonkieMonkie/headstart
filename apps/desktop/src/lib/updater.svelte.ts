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

// Checks GitHub Releases for a newer signed build and installs it.
// Update signatures use Tauri's own key, so this works without OS code signing.
// It checks at start and every 6 hours while the app runs (Headstart stays
// open all day in the tray). Nothing is downloaded before the user clicks
// Update, and installing waits until no session or break is running.

import { invoke } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { inTauri } from "./tauri.ts";

export type UpdateStatus =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "up-to-date" }
  | { kind: "available"; version: string }
  | { kind: "installing"; percent: number | null }
  | { kind: "error"; message: string };

const EVERY = 6 * 60 * 60 * 1000;

export class Updater {
  status = $state<UpdateStatus>({ kind: "idle" });
  /** Runs before an update is installed, to copy the database first. */
  beforeInstall: (version: string) => Promise<void> = async () => {};
  #update: Update | null = null;
  #timer: ReturnType<typeof setInterval> | null = null;

  /** Checks now and then every 6 hours, until `stop`. */
  start(): void {
    if (!inTauri || this.#timer) return;
    void this.check({ quiet: true });
    this.#timer = setInterval(() => void this.check({ quiet: true }), EVERY);
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  /**
   * Looks for a newer version. A quiet check (at start and every 6 hours)
   * keeps a found update on screen and says nothing when it fails, so a
   * missing network never shows an error nobody asked for.
   */
  async check({ quiet = false }: { quiet?: boolean } = {}): Promise<void> {
    if (!inTauri) {
      if (!quiet) this.status = { kind: "error", message: "Updates only work in the desktop app." };
      return;
    }
    if (this.status.kind === "installing" || this.status.kind === "checking") return;
    if (quiet && this.status.kind === "available") return;
    const before = this.status;
    if (!quiet) this.status = { kind: "checking" };
    try {
      const update = await check();
      if (update) {
        this.#update = update;
        this.status = { kind: "available", version: update.version };
      } else if (!quiet) {
        this.status = { kind: "up-to-date" };
      }
    } catch (error) {
      this.status = quiet ? before : { kind: "error", message: describe(error) };
    }
  }

  /** Opens the release notes of the update on GitHub in the browser. */
  async whatsNew(): Promise<void> {
    if (this.status.kind !== "available") return;
    try {
      await invoke("open_release_notes", { version: this.status.version });
    } catch (error) {
      this.status = { kind: "error", message: describe(error) };
    }
  }

  async install(): Promise<void> {
    const update = this.#update;
    if (!update) return;
    let total = 0;
    let received = 0;
    this.status = { kind: "installing", percent: null };
    try {
      await this.beforeInstall(update.version);
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? 0;
        if (event.event === "Progress") received += event.data.chunkLength;
        this.status = {
          kind: "installing",
          percent: total > 0 ? Math.round((received / total) * 100) : null,
        };
      });
      await relaunch();
    } catch (error) {
      this.status = { kind: "error", message: describe(error) };
    }
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
