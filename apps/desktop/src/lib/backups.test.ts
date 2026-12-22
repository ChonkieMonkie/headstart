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

import { beforeEach, describe, expect, it, vi } from "vitest";

const files = vi.hoisted(() => ({ made: [] as string[] }));
vi.mock("./shell.ts", () => ({
  backupFiles: {
    start: async (label: string) => (files.made.includes(label) ? null : "/unfinished.db"),
    finish: async (label: string) => void files.made.push(label),
  },
}));

const { Backups } = await import("./backups.svelte.ts");
const noon = (day: number) => new Date(2026, 11, day, 12).getTime();

beforeEach(() => {
  files.made = [];
});

describe("Backups", () => {
  it("makes one copy a day", async () => {
    const copyTo = vi.fn(async () => {});
    const backups = new Backups();
    backups.use({ copyTo });
    await backups.daily(noon(22));
    await backups.daily(noon(22) + 1000);
    await backups.daily(noon(23));
    expect(copyTo).toHaveBeenCalledTimes(2);
    expect(files.made).toEqual(["2026-12-22", "2026-12-23"]);
  });

  it("copies before an update, and never stops it", async () => {
    const backups = new Backups();
    backups.use({
      copyTo: async () => {
        throw new Error("disk full");
      },
    });
    await backups.beforeUpdate("1.0.3");
    expect(files.made).toEqual([]);
    expect(backups.error).toBe("disk full");
  });

  it("copies nothing without a database file", async () => {
    const backups = new Backups();
    await backups.daily(noon(22));
    expect(backups.available).toBe(false);
    expect(files.made).toEqual([]);
  });
});
