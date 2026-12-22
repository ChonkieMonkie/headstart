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

// Which columns of a chart get a label under them.

/**
 * The columns to label so that no two labels are closer than `gap` pixels.
 * The last column always has one ("Today"), and a regular label too close to
 * it is left out.
 */
export function labelledColumns(count: number, width: number, gap: number): Set<number> {
  const shown = new Set<number>();
  if (count === 0) return shown;
  const last = count - 1;
  const column = width / count;
  const every = column > 0 ? Math.max(1, Math.ceil(gap / column)) : count;
  for (let i = 0; i < last; i += every) if (last - i >= every) shown.add(i);
  return shown.add(last);
}
