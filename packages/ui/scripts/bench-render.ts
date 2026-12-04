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

// Times drawing every item on a mascot, as the wardrobe does.
import { items } from "@headstart/content";
import { itemPreview } from "../src/mascot/look.ts";
import { renderMascot } from "../src/mascot/render.ts";

const heads = items.filter((i) => i.slot === "head");
for (let round = 0; round < 3; round++) {
  const t = performance.now();
  let chars = 0;
  for (const item of heads)
    chars += renderMascot(itemPreview(item, "maple", items), "idle", { still: true }).length;
  const ms = performance.now() - t;
  console.log(
    `${heads.length} heads: ${ms.toFixed(0)} ms, ${(ms / heads.length).toFixed(2)} ms each, ${(chars / heads.length / 1024).toFixed(1)} KB each`,
  );
}
