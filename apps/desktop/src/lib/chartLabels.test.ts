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

import { describe, expect, it } from "vitest";
import { labelledColumns } from "./chartLabels.ts";

describe("labelledColumns", () => {
  it("labels every column when there is room", () => {
    expect([...labelledColumns(7, 700, 80)]).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("never puts two labels closer than the gap, and always labels the last column", () => {
    for (const count of [1, 2, 14, 31, 107, 365]) {
      for (const width of [320, 540, 900, 1400]) {
        const shown = [...labelledColumns(count, width, 60)];
        expect(shown.at(-1)).toBe(count - 1);
        for (let i = 1; i < shown.length; i++) {
          const pixels = (((shown[i] ?? 0) - (shown[i - 1] ?? 0)) * width) / count;
          expect(pixels).toBeGreaterThanOrEqual(60);
        }
      }
    }
  });

  it("copes with no columns and with a chart that has no width yet", () => {
    expect(labelledColumns(0, 500, 60).size).toBe(0);
    expect([...labelledColumns(30, 0, 60)]).toEqual([29]);
  });
});
