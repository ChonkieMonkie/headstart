<!--
  Headstart, a study companion that helps you get started, stay focused and keep going.
  Copyright (C) 2026  ChonkieMonkie

  This program is free software: you can redistribute it and/or modify
  it under the terms of the GNU General Public License as published by
  the Free Software Foundation, either version 3 of the License, or
  (at your option) any later version.

  This program is distributed in the hope that it will be useful,
  but WITHOUT ANY WARRANTY; without even the implied warranty of
  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
  GNU General Public License for more details.

  You should have received a copy of the GNU General Public License
  along with this program.  If not, see <https://www.gnu.org/licenses/>.

<!--
  Archived courses, at the bottom of Courses: a closed dropdown, shown only
  when there is one. Each course can open its notes or come back with Restore,
  which asks for a new exam date when the old one has passed.
-->
<script lang="ts">
  import { daysUntil, formatMinutes, localDayKey, restoreCourse, updateCourse } from "@headstart/core";
  import { courseColor } from "@headstart/ui";
  import DatePicker from "./DatePicker.svelte";
  import { plural, shortDate } from "$lib/format.ts";
  import type { Study } from "$lib/study.svelte.ts";

  let { study }: { study: Study } = $props();

  const courses = $derived(study.archivedCourses);
  /** The course asking for a new exam date before it comes back, and the date picked. */
  let asking = $state<string | null>(null);
  let examDate = $state("");
  let error = $state<string | null>(null);

  function summary(courseId: string): string {
    const state = study.state;
    if (!state) return "";
    let minutes = 0;
    let sessions = 0;
    for (const r of state.sessions.values()) {
      if (r.courseId !== courseId) continue;
      minutes += r.score.focusMinutes;
      sessions += 1;
    }
    const notes = [...state.reviews.values()].filter((r) => r.courseId === courseId).length;
    return [formatMinutes(minutes), plural(sessions, "session"), plural(notes, "note")].join(" · ");
  }

  async function restore(courseId: string, exam: string | null | undefined): Promise<void> {
    error = null;
    if (exam !== undefined) {
      const updated = await study.run((s) => updateCourse(s, courseId, { examDate: exam }));
      if (!updated.ok) {
        error = updated.reason;
        return;
      }
    }
    const result = await study.run((s) => restoreCourse(s, courseId));
    if (!result.ok) error = result.reason;
    asking = null;
  }

  function startRestore(courseId: string, oldExam: string | null): void {
    if (oldExam && daysUntil(oldExam, study.now) < 0) {
      asking = courseId;
      examDate = "";
      return;
    }
    void restore(courseId, undefined);
  }
</script>

{#if courses.length > 0}
  <details class="archive">
    <summary>
      <span>Archived courses ({courses.length})</span>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
    </summary>
    <ul>
      {#each courses as course (course.id)}
        <li>
          <div class="row">
            <span class="dot" style:background={courseColor(course.color)} aria-hidden="true"></span>
            <span class="text">
              <strong>{course.code ? `${course.code} · ` : ""}{course.name}</strong>
              <span class="sub">
                {course.archivedAt ? `Archived ${shortDate(course.archivedAt)} · ` : ""}{summary(course.id)}
              </span>
            </span>
            <a class="secondary" href="/notes?course={course.id}">Notes</a>
            <button type="button" class="primary" onclick={() => startRestore(course.id, course.examDate)}>Restore</button>
          </div>
          {#if asking === course.id}
            <div class="ask" role="group" aria-label="New exam date for {course.name}">
              <p>
                The exam date, {course.examDate ? shortDate(new Date(`${course.examDate}T12:00`).getTime()) : ""}, has
                passed. Pick a new one, or bring the course back without one.
              </p>
              <DatePicker bind:value={examDate} label="New exam date" optional min={localDayKey(study.now)} />
              <div class="actions">
                <button type="button" class="primary" disabled={!examDate} onclick={() => restore(course.id, examDate)}>
                  Restore with this date
                </button>
                <button type="button" class="secondary" onclick={() => restore(course.id, null)}>Restore without a date</button>
                <button type="button" class="link" onclick={() => (asking = null)}>Cancel</button>
              </div>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  </details>
{/if}

<style>
  .archive {
    margin-top: 24px;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-lg);
    background: var(--hs-surface);
  }

  summary {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: 52px;
    padding: 0 18px;
    font-weight: 800;
    cursor: pointer;
    list-style: none;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  summary svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: transform 0.15s;
  }

  details[open] summary svg {
    transform: rotate(180deg);
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0 18px 6px;
  }

  li {
    padding: 12px 0;
    border-top: 1px solid var(--hs-line);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }

  .dot {
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
  }

  .text {
    flex: 1;
    min-width: 180px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .sub {
    font-size: 13px;
    color: var(--hs-ink-muted);
  }

  .primary,
  .secondary,
  .link {
    min-height: 40px;
    padding: 0 14px;
    border-radius: 10px;
    font: inherit;
    font-size: 14px;
    font-weight: 800;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    text-decoration: none;
  }

  .primary {
    border: 1px solid var(--hs-accent);
    background: var(--hs-accent);
    color: var(--hs-on-accent);
  }

  .primary:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .secondary {
    border: 1px solid var(--hs-line);
    background: var(--hs-surface);
    color: var(--hs-ink);
  }

  .link {
    border: 0;
    background: none;
    color: var(--hs-accent-strong);
  }

  .ask {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 12px;
    padding: 14px;
    border-radius: 12px;
    background: var(--hs-ground);
  }

  .ask p {
    margin: 0;
    color: var(--hs-ink-muted);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .error {
    margin: 0 18px 12px;
    color: var(--hs-danger);
  }

  summary:focus-visible,
  button:focus-visible,
  a:focus-visible {
    outline: 3px solid var(--hs-accent);
    outline-offset: 2px;
  }
</style>
