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

// Times how long opening a long log takes (the app does this at every start).
import {
  defaultContext,
  MemoryEventStore,
  plaqueStandings,
  StudyEngine,
  simulateStudy,
} from "../src/index.ts";

const weeks = Number(process.argv[2] ?? "104");
const { engine } = await simulateStudy({
  ctx: defaultContext,
  seed: "bench",
  weeks,
  sessionsPerDay: [2, 6],
  restDays: [0],
});
const events = [...engine.events];
console.log("events", events.length);
for (let i = 0; i < 3; i++) {
  const t = performance.now();
  const e = await StudyEngine.open(
    new MemoryEventStore(events),
    { deviceId: "simulation" },
    defaultContext,
  );
  const opened = performance.now() - t;
  const t2 = performance.now();
  plaqueStandings(e.state, Date.now(), defaultContext);
  const plaques = performance.now() - t2;
  console.log(`open ${opened.toFixed(0)} ms, plaques ${plaques.toFixed(0)} ms`);
}
