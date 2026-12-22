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

import {
  cancelPlan,
  defaultContext,
  MemoryEventStore,
  planSession,
  StudyEngine,
} from "@headstart/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppleEvent } from "./shell.ts";

/** A stand-in for Apple Calendar with one calendar. */
const calendar = vi.hoisted(() => ({
  exists: true,
  answers: true,
  events: new Map<string, AppleEvent>(),
  count: 0,
}));

vi.mock("./tauri.ts", () => ({ inTauri: true }));
vi.mock("./shell.ts", () => ({
  appleCalendar: {
    status: async () => "granted",
    list: async () =>
      calendar.exists
        ? [{ id: "cal", title: "Headstart", source: "iCloud", icloud: true, writable: true }]
        : [],
    events: async () => (calendar.exists ? [...calendar.events.values()] : []),
    get: async (id: string) => {
      if (!calendar.answers) throw new Error("Apple Calendar did not answer in time");
      return calendar.events.get(id) ?? null;
    },
    save: async (event: AppleEvent & { id: string | null }) => {
      const id = event.id ?? `event-${++calendar.count}`;
      calendar.events.set(id, { ...event, id, location: "", allDay: false });
      return id;
    },
    delete: async (id: string) => void calendar.events.delete(id),
  },
}));

const { AppleSync } = await import("./applecal.svelte.ts");

const DAY = 86_400_000;

async function setUp(sessions: number) {
  const engine = await StudyEngine.open(new MemoryEventStore(), { deviceId: "a" }, defaultContext);
  for (let i = 1; i <= sessions; i++) {
    await engine.run((s) =>
      planSession(s, { planId: `p${i}`, startAt: new Date(Date.now() + i * DAY), minutes: 25 }),
    );
  }
  const study = {
    get state() {
      return engine.state;
    },
    run: engine.run.bind(engine),
    newId: () => crypto.randomUUID(),
    course: () => null,
    task: () => null,
    planning: { todosForPlan: () => [] },
  };
  // Only the parts of Study that the sync uses.
  const sync = new AppleSync(study as never, { setAppleSource: () => {} } as never);
  sync.status = "granted";
  sync.saved = { ...sync.saved, enabled: true, calendarId: "cal" };
  await sync.sync();
  const planned = () => [...engine.state.plans.values()].filter((p) => !p.cancelled).length;
  return { engine, sync, planned };
}

beforeEach(() => {
  calendar.exists = true;
  calendar.answers = true;
  calendar.events.clear();
});

describe("Apple Calendar sync", () => {
  it("makes one event per planned session", async () => {
    const { sync, planned } = await setUp(3);
    expect(planned()).toBe(3);
    expect(calendar.events.size).toBe(3);
    await sync.sync();
    expect(calendar.events.size).toBe(3);
  });

  it("cancels the session when its one event is deleted", async () => {
    const { sync, planned } = await setUp(3);
    calendar.events.delete(`event-${calendar.count}`);
    await sync.sync();
    expect(planned()).toBe(3);
    await sync.sync();
    expect(planned()).toBe(2);
    expect(sync.gone).toEqual([]);
  });

  it("pauses and keeps the plan when the calendar is gone", async () => {
    const { sync, planned } = await setUp(6);
    calendar.exists = false;
    for (let i = 0; i < 4; i++) await sync.sync();
    expect(planned()).toBe(6);
    expect(sync.calendarGone).toBe(true);
    expect(sync.error).toContain("Your plan is safe");

    calendar.exists = true;
    await sync.sync();
    expect(planned()).toBe(6);
    expect(calendar.events.size).toBe(6);
    expect(sync.calendarGone).toBe(false);
    expect(sync.error).toBeNull();
  });

  it("asks before it cancels several sessions, and keeps asking", async () => {
    const { engine, sync, planned } = await setUp(4);
    calendar.events.clear();
    await sync.sync();
    await sync.sync();
    expect(planned()).toBe(4);
    expect(sync.gone).toHaveLength(4);

    // Cancelling some of them by hand never makes the last one go by itself.
    for (const id of ["p1", "p2", "p3"]) await engine.run((s) => cancelPlan(s, id));
    await sync.sync();
    await sync.sync();
    expect(planned()).toBe(1);
    expect(sync.gone).toHaveLength(1);
  });

  it("asks when events disappear a few at a time", async () => {
    const { sync, planned } = await setUp(4);
    const ids = [...calendar.events.keys()];
    calendar.events.delete(ids[0] as string);
    await sync.sync();
    calendar.events.delete(ids[1] as string);
    await sync.sync();
    expect(planned()).toBe(4);
    await sync.sync();
    expect(sync.gone).toHaveLength(2);
  });

  it("puts the events back, or cancels the sessions, as the user answers", async () => {
    const back = await setUp(3);
    calendar.events.clear();
    await back.sync.sync();
    await back.sync.sync();
    await back.sync.restoreGone();
    expect(back.planned()).toBe(3);
    expect(calendar.events.size).toBe(3);

    calendar.events.clear();
    await back.sync.sync();
    await back.sync.sync();
    await back.sync.cancelGone();
    expect(back.planned()).toBe(0);
    expect(calendar.events.size).toBe(0);
    expect(back.sync.gone).toEqual([]);
  });

  it("does not take a calendar that does not answer for a deleted event", async () => {
    const { sync, planned } = await setUp(1);
    calendar.events.clear();
    calendar.answers = false;
    for (let i = 0; i < 4; i++) await sync.sync();
    expect(planned()).toBe(1);
  });

  it("moves the session when its event is moved", async () => {
    const { engine, sync } = await setUp(1);
    const [event] = calendar.events.values();
    if (!event) throw new Error("no event");
    const start = event.start + 2 * 3_600_000;
    calendar.events.set(event.id, { ...event, start, end: event.end + 2 * 3_600_000 });
    await sync.sync();
    expect(Math.abs((engine.state.plans.get("p1")?.startAt ?? 0) - start)).toBeLessThan(1000);
  });
});
