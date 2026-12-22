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
-->

<!--
  Stats: one row of filters (a range and the courses), six tiles, focus over
  time by course with its share as a donut, per course, work modes, per task,
  three weekly trends and the weeks with the goal met. Everything comes from
  statsFor in core, and so do both exports.
-->
<script lang="ts">
  import { daysUntil, formatMinutes, localDayKey, type StatsPreset, startOfDay } from "@headstart/core";
  import { courseColor } from "@headstart/ui";
  import DatePicker from "#lib/components/DatePicker.svelte";
  import YourWeeks from "#lib/components/YourWeeks.svelte";
  import Donut from "#lib/components/stats/Donut.svelte";
  import StackedBars from "#lib/components/stats/StackedBars.svelte";
  import StatsPrint from "#lib/components/stats/StatsPrint.svelte";
  import TrendLine from "#lib/components/stats/TrendLine.svelte";
  import { useApp } from "#lib/context.ts";
  import { dayAndMonth, examLabel, plural, shortDate, weekdayOf } from "#lib/format.ts";
  import { MODE_COLORS, MODE_LABELS } from "#lib/modes.ts";
  import { printPage, saveExport } from "#lib/shell.ts";
  import { exportName } from "@headstart/core";

  const { study } = useApp();

  const PRESETS: { id: StatsPreset; label: string }[] = [
    { id: "week", label: "Week" },
    { id: "month", label: "Month" },
    { id: "term", label: "Term" },
    { id: "all", label: "All" },
    { id: "custom", label: "Custom…" },
  ];

  let preset = $state<StatsPreset>("term");
  const today = $derived(localDayKey(study.now));
  let customFrom = $state(localDayKey(Date.now() - 27 * 86_400_000));
  let customTo = $state(localDayKey(Date.now()));
  /** The courses picked, or null for all of them. */
  let picked = $state<string[] | null>(null);
  let grouping = $state<"day" | "week" | null>(null);
  let asTable = $state(false);
  let showAllTasks = $state(false);
  let sortBy = $state<"sessions" | "minutes" | "todos" | "last">("sessions");

  const range = $derived.by(() => {
    if (preset !== "custom") return study.rangeOf(preset);
    const a = [customFrom, customTo].sort()[0] ?? customFrom;
    const b = a === customFrom ? customTo : customFrom;
    const next = new Date(startOfDay(b));
    next.setDate(next.getDate() + 1);
    return { from: startOfDay(a), to: next.getTime() };
  });
  const filter = $derived({ ...range, courseIds: picked, ...(grouping ? { grouping } : {}) });
  const report = $derived(study.statsFor(filter));

  function pickPreset(id: StatsPreset): void {
    preset = id;
    grouping = null;
  }

  // Courses for the chips: active ones, then archived ones (finished courses count too).
  const chipCourses = $derived([...study.courses, ...study.archivedCourses]);
  function toggleCourse(id: string): void {
    const now = picked ?? [];
    const next = now.includes(id) ? now.filter((c) => c !== id) : [...now, id];
    picked = next.length === 0 || next.length === chipCourses.length ? null : next;
  }

  const NONE = "var(--hs-ink-disabled)";
  const colorOf = (id: string | null) => (id ? courseColor(study.course(id)?.color) : NONE);
  const nameOf = (id: string | null) => {
    const c = id ? study.course(id) : null;
    return c ? c.code || c.name : "No course";
  };
  const fullNameOf = (id: string | null) => {
    const c = id ? study.course(id) : null;
    return c ? (c.code ? `${c.code} · ${c.name}` : c.name) : "No course";
  };
  const taskTitle = (id: string) => study.task(id)?.title ?? "A deleted task";
  const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
  const examLabelOf = (exam: string | null) =>
    exam ? (daysUntil(exam, study.now) < 0 ? "Passed" : shortDate(startOfDay(exam))) : "–";

  const rangeLabel = $derived(
    report ? `${shortDate(report.from)} to ${shortDate(report.to - 1)}` : "",
  );
  const coursesLabel = $derived(picked === null ? "all courses" : picked.map((id) => nameOf(id)).join(", "));

  /** Room for one label under the chart: "Tue", "W35", "25 Aug" or "Tue 25 Aug". */
  const labelGap = $derived.by(() => {
    const columns = report?.buckets.length ?? 0;
    if (report?.grouping === "week") return 56;
    return columns <= 7 ? 36 : columns <= 14 ? 84 : 60;
  });
  /** The label of a column, or (with index -1) its full name for the tooltip and the table. */
  function labelOf(key: string, i: number): string {
    if (!report) return "";
    const ms = startOfDay(key);
    const last = i === report.buckets.length - 1;
    if (report.grouping === "week") {
      if (i < 0) return `Week of ${shortDate(ms)}`;
      return last && key <= today && today < localDayKey(ms + 7 * 86_400_000) ? "This wk" : `W${weekNumber(key)}`;
    }
    if (i < 0) return shortDate(ms);
    if (key === today) return "Today";
    if (report.buckets.length <= 7) return weekdayOf(key);
    return report.buckets.length <= 14 ? shortDate(ms) : dayAndMonth(ms);
  }
  function weekNumber(monday: string): number {
    const thursday = new Date(`${monday}T12:00:00Z`);
    thursday.setUTCDate(thursday.getUTCDate() + 3);
    const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
    return Math.floor((thursday.getTime() - yearStart) / (7 * 86_400_000)) + 1;
  }

  const tiles = $derived(
    report
      ? [
          { title: "Focus time", value: formatMinutes(report.focusMinutes), note: plural(report.sessions, "session") },
          {
            title: "On-time starts",
            value: pct(report.onTimeRate),
            note: report.plannedStarts === 0 ? "Plan a session to start counting" : `${report.onTimeStarts} of ${plural(report.plannedStarts, "planned start")}`,
          },
          {
            title: "Focus rating",
            value: report.averageRating === null ? "–" : `${report.averageRating.toFixed(1)} / 5`,
            note: report.ratedSessions === 0 ? "Rate a session when it ends" : `Average of ${plural(report.ratedSessions, "rated session")}`,
          },
          {
            title: "Remembered",
            value: pct(report.rememberedRate),
            note: report.reviews === 0 ? "Review your notes to count" : `of ${plural(report.reviews, "review")}`,
          },
          {
            title: "Weeks met",
            value: `${report.weeksMet} of ${report.weeksCounted}`,
            note: `Your goal: ${plural(report.goalDays, "study day")}`,
          },
          {
            title: "Distraction-free",
            value: pct(report.distractionFreeRate),
            note: report.averageNudges === null ? "Of sessions of 10 minutes or more" : `${report.averageNudges.toFixed(1)} nudges per session`,
          },
        ]
      : [],
  );

  const coursePeak = $derived(Math.max(1, ...(report?.byCourse.map((c) => c.minutes) ?? [1])));
  const sortedTasks = $derived.by(() => {
    const list = [...(report?.tasks ?? [])];
    const key = {
      sessions: (t: (typeof list)[number]) => t.sessions,
      minutes: (t: (typeof list)[number]) => t.minutes,
      todos: (t: (typeof list)[number]) => t.todosDone,
      last: (t: (typeof list)[number]) => t.lastStudied,
    }[sortBy];
    return list.sort((a, b) => key(b) - key(a));
  });
  const shownTasks = $derived(showAllTasks ? sortedTasks : sortedTasks.slice(0, 5));

  // Export
  let menuOpen = $state(false);
  let csvOpen = $state(false);
  let includeNotes = $state(false);
  let exportNote = $state<string | null>(null);

  function toggleMenu(): void {
    menuOpen = !menuOpen;
    csvOpen = false;
  }

  async function saveCsv(): Promise<void> {
    exportNote = null;
    try {
      const folder = await saveExport(exportName(filter), study.exportCsv(filter, includeNotes));
      if (folder) exportNote = `Saved five CSV files in ${folder.split("/").pop() ?? folder}.`;
      csvOpen = false;
      menuOpen = false;
    } catch (error) {
      exportNote = `Could not save the files: ${String(error)}`;
    }
  }

  async function savePdf(): Promise<void> {
    menuOpen = false;
    exportNote = null;
    try {
      await printPage();
    } catch (error) {
      exportNote = `Could not open printing: ${String(error)}`;
    }
  }
</script>

<svelte:window
  onclick={(e) => {
    if (menuOpen && !(e.target as HTMLElement).closest(".export")) menuOpen = false;
  }}
  onkeydown={(e) => {
    if (e.key === "Escape") menuOpen = false;
  }}
/>

<header class="top">
  <div>
    <h1>Stats</h1>
    <p class="lead">Everything here is counted from your own sessions, on this computer.</p>
  </div>
  <div class="export">
    <button type="button" class="secondary" aria-expanded={menuOpen} aria-haspopup="menu" onclick={toggleMenu}>
      Export
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
    </button>
    {#if menuOpen}
      <div class="menu" role="menu" aria-label="Export">
        {#if csvOpen}
          <div class="csv">
            <strong>CSV for a spreadsheet</strong>
            <span>Five files in a new folder: sessions, reviews, tasks, weeks and a summary, for {rangeLabel}.</span>
            <label class="check"><input type="checkbox" bind:checked={includeNotes} /> Include my notes (recall notes and reflections)</label>
            <div class="row-buttons">
              <button type="button" class="primary" onclick={saveCsv}>Save CSV files</button>
              <button type="button" class="link" onclick={() => (csvOpen = false)}>Back</button>
            </div>
          </div>
        {:else}
          <button type="button" role="menuitem" onclick={() => (csvOpen = true)}>
            CSV for a spreadsheet<span>Five files: sessions, reviews, tasks, weeks and a summary</span>
          </button>
          <button type="button" role="menuitem" onclick={savePdf}>
            PDF summary<span>This page on two printable pages; pick Save as PDF</span>
          </button>
        {/if}
      </div>
    {/if}
  </div>
</header>
{#if exportNote}<p class="export-note" role="status">{exportNote}</p>{/if}

<div class="filters">
  <div class="segments" role="group" aria-label="Range">
    {#each PRESETS as p (p.id)}
      <button type="button" aria-pressed={preset === p.id} onclick={() => pickPreset(p.id)}>{p.label}</button>
    {/each}
  </div>
  <span class="range">{rangeLabel}</span>
  {#if chipCourses.length > 0}
    <span class="divider" aria-hidden="true"></span>
    <div class="chips" role="group" aria-label="Courses">
      <button type="button" class="chip" aria-pressed={picked === null} onclick={() => (picked = null)}>All courses</button>
      {#each chipCourses as c (c.id)}
        <button type="button" class="chip" aria-pressed={picked?.includes(c.id) ?? false} onclick={() => toggleCourse(c.id)}>
          <span class="dot" style:background={courseColor(c.color)} aria-hidden="true"></span>{c.code || c.name}
        </button>
      {/each}
    </div>
  {/if}
</div>
{#if preset === "custom"}
  <div class="custom">
    <div class="field"><span>From</span><DatePicker bind:value={customFrom} label="From" /></div>
    <div class="field"><span>To</span><DatePicker bind:value={customTo} label="To" /></div>
  </div>
{/if}

{#if report}
  <section class="tiles" aria-label="Totals">
    {#each tiles as t (t.title)}
      <div class="tile"><p class="label">{t.title}</p><p class="value">{t.value}</p><p class="note">{t.note}</p></div>
    {/each}
  </section>

  <section class="card" aria-labelledby="time-h">
    <div class="card-head">
      <div>
        <h2 id="time-h">Focus over time</h2>
        <p class="sub">Hours of focus per {report.grouping}, by course, and how the time splits between courses</p>
      </div>
      <div class="head-buttons">
        <div class="segments small" role="group" aria-label="Group by">
          <button type="button" aria-pressed={report.grouping === "day"} onclick={() => (grouping = "day")}>Per day</button>
          <button type="button" aria-pressed={report.grouping === "week"} onclick={() => (grouping = "week")}>Per week</button>
        </div>
        <button type="button" class="secondary" aria-pressed={asTable} onclick={() => (asTable = !asTable)}>{asTable ? "Show chart" : "Show as table"}</button>
      </div>
    </div>
    <div class="time">
      <div class="bars">
        {#if asTable}
          <table>
            <thead><tr><th scope="col">{report.grouping === "day" ? "Day" : "Week"}</th>{#each report.byCourse as c (c.courseId ?? "none")}<th scope="col" class="r">{nameOf(c.courseId)}</th>{/each}<th scope="col" class="r">Total</th></tr></thead>
            <tbody>
              {#each report.buckets as b (b.key)}
                <tr><td>{labelOf(b.key, -1)}</td>{#each b.byCourse as s (s.courseId ?? "none")}<td class="r">{formatMinutes(s.minutes)}</td>{/each}<td class="r"><b>{formatMinutes(b.minutes)}</b></td></tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <StackedBars buckets={report.buckets} {colorOf} {nameOf} {labelOf} {labelGap} />
        {/if}
        <div class="legend">
          {#each report.byCourse as c (c.courseId ?? "none")}<span><span class="dot" style:background={colorOf(c.courseId)} aria-hidden="true"></span>{fullNameOf(c.courseId)}</span>{/each}
        </div>
      </div>
      <div class="share">
        <p class="share-h">Share of focus time</p>
        <Donut
          size={170}
          total={formatMinutes(report.focusMinutes)}
          slices={report.byCourse.map((c) => ({ key: c.courseId ?? "none", label: nameOf(c.courseId), minutes: c.minutes, color: colorOf(c.courseId) }))}
        />
        <ul class="shares">
          {#each report.byCourse as c (c.courseId ?? "none")}
            <li>
              <span class="dot" style:background={colorOf(c.courseId)} aria-hidden="true"></span>
              <strong>{nameOf(c.courseId)}</strong>
              <span class="muted"><b>{pct(report.focusMinutes ? c.minutes / report.focusMinutes : null)}</b> · {formatMinutes(c.minutes)}</span>
            </li>
          {/each}
        </ul>
      </div>
    </div>
  </section>

  <div class="two">
    <section class="card" aria-labelledby="course-h">
      <h2 id="course-h">Per course</h2>
      {#if report.byCourse.length === 0}
        <p class="sub">Finish a session in this range to see it here.</p>
      {:else}
        <ul class="per-course">
          {#each report.byCourse as c (c.courseId ?? "none")}
            <li>
              <span class="name"><strong>{nameOf(c.courseId)}</strong>{#if c.courseId}<small>{study.course(c.courseId)?.name}</small>{/if}</span>
              <span class="track"><span class="fill" style:width="{(c.minutes / coursePeak) * 100}%" style:background={colorOf(c.courseId)}></span></span>
              <span class="time-v">{formatMinutes(c.minutes)}</span>
              <span class="sub-line">
                {plural(c.sessions, "session")}{c.reviews ? ` · ${pct(c.remembered / c.reviews)} remembered` : ""}{c.examDate ? ` · ${examLabel(daysUntil(c.examDate, study.now))}` : ""}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
    <section class="card" aria-labelledby="mode-h">
      <h2 id="mode-h">How you studied</h2>
      <p class="sub">Work modes, share of focus time</p>
      {#if report.focusMinutes > 0}
        <div class="modebar" role="img" aria-label="Work modes: {report.modes.map((m) => `${m.mode ? MODE_LABELS[m.mode].name : 'Not picked'} ${pct(m.minutes / report.focusMinutes)}`).join(', ')}">
          {#each report.modes as m (m.mode ?? "none")}<span style:flex-grow={m.minutes} style:background={MODE_COLORS[m.mode ?? "none"]}></span>{/each}
        </div>
        <ul class="modes">
          {#each report.modes as m (m.mode ?? "none")}
            <li><span class="dot" style:background={MODE_COLORS[m.mode ?? "none"]} aria-hidden="true"></span><span class="grow">{m.mode ? MODE_LABELS[m.mode].name : "Not picked"}</span><strong>{pct(m.minutes / report.focusMinutes)}</strong></li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>

  <section class="card" aria-labelledby="task-h">
    <div class="card-head">
      <h2 id="task-h">Per task</h2>
      {#if report.tasks.length > 0}<span class="sub">Click a column to sort · {shownTasks.length} of {plural(report.tasks.length, "task")}</span>{/if}
    </div>
    {#if report.tasks.length === 0}
      <p class="sub">Sessions on a task show up here.</p>
    {:else}
      <table>
        <thead>
          <tr>
            <th scope="col">Task</th>
            <th scope="col">Course</th>
            {#each [["sessions", "Sessions"], ["minutes", "Focus time"], ["todos", "To-dos done"], ["last", "Last studied"]] as [key, title] (key)}
              <th scope="col" class="r" aria-sort={sortBy === key ? "descending" : "none"}>
                <button type="button" class="sort" onclick={() => (sortBy = key as typeof sortBy)}>{title}{#if sortBy === key}<span aria-hidden="true"> ↓</span>{/if}</button>
              </th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each shownTasks as t (t.taskId)}
            <tr>
              <td><strong>{taskTitle(t.taskId)}</strong></td>
              <td><span class="dot" style:background={colorOf(t.courseId)} aria-hidden="true"></span>{nameOf(t.courseId)}</td>
              <td class="r">{t.sessions}</td>
              <td class="r">{formatMinutes(t.minutes)}</td>
              <td class="r">{t.todosDone} of {t.todosTotal}</td>
              <td class="r">{shortDate(t.lastStudied)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if report.tasks.length > 5}
        <div><button type="button" class="link" onclick={() => (showAllTasks = !showAllTasks)}>{showAllTasks ? "Show the top 5" : `Show all ${report.tasks.length} tasks`}</button></div>
      {/if}
    {/if}
  </section>

  <div class="three">
    <section class="card" aria-labelledby="ot-h">
      <h2 id="ot-h" class="small-h">On-time starts</h2>
      <p class="sub">Share of planned sessions started on time, per week</p>
      <TrendLine values={report.trends.map((t) => t.onTimeRate)} min={0} max={1} color="var(--hs-accent)" format={pct} label="On-time starts per week" />
    </section>
    <section class="card" aria-labelledby="fr-h">
      <h2 id="fr-h" class="small-h">Focus rating</h2>
      <p class="sub">Average of the sessions you rated, per week</p>
      <TrendLine values={report.trends.map((t) => t.averageRating)} min={1} max={5} color="#E8890C" format={(v) => v.toFixed(1)} label="Focus rating per week" />
    </section>
    <section class="card" aria-labelledby="rv-h">
      <h2 id="rv-h" class="small-h">Reviews</h2>
      <p class="sub">Notes remembered when reviewed, per week</p>
      <TrendLine values={report.trends.map((t) => t.rememberedRate)} min={0} max={1} color="var(--hs-success)" format={pct} label="Reviews remembered per week" />
    </section>
  </div>

  <section class="card" aria-labelledby="wm-h">
    <div class="card-head">
      <h2 id="wm-h">Weeks with your goal met</h2>
      <span class="sub">{report.weeksMet} of {report.weeksCounted} · best run {plural(report.bestRun, "week")}</span>
    </div>
    <ul class="weeks">
      {#each report.weeks as w (w.week)}
        <li aria-label="Week {weekNumber(w.week)}: {w.result === 'met' ? 'met' : w.result === 'freeze' ? 'kept by a freeze' : w.result === 'now' ? `this week, ${w.studyDays} of ${w.goal} days so far` : 'missed'}">
          <span class="wk {w.result}">
            {#if w.result === "met"}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>{/if}
          </span>
          <small>{w.result === "now" ? "Now" : `W${weekNumber(w.week)}`}</small>
        </li>
      {/each}
    </ul>
    <p class="sub">Green: met · outlined: missed · blue: kept by a freeze · dashed: this week</p>
  </section>

  <YourWeeks {study} />

  <StatsPrint {report} {rangeLabel} {coursesLabel} {colorOf} {nameOf} {fullNameOf} {taskTitle} {labelOf} {examLabelOf} {tiles} />
{/if}

<style>
  .top {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    margin-bottom: 18px;
  }

  h1 {
    margin: 0;
    font-family: var(--hs-font-display);
    font-weight: 600;
    font-size: 2.1rem;
  }

  .lead,
  .sub {
    margin: 4px 0 0;
    color: var(--hs-ink-muted);
  }

  .sub {
    font-size: 14px;
  }

  .export {
    position: relative;
  }

  .export > .secondary svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .menu {
    position: absolute;
    right: 0;
    top: calc(100% + 8px);
    z-index: 5;
    width: 320px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px;
    border: 1px solid var(--hs-line);
    border-radius: 16px;
    background: var(--hs-surface);
    box-shadow: 0 18px 40px rgb(0 0 0 / 0.16);
  }

  .menu > button {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 12px;
    border: 0;
    border-radius: 10px;
    background: none;
    font: inherit;
    font-weight: 800;
    color: var(--hs-ink);
    text-align: left;
    cursor: pointer;
  }

  .menu > button:hover,
  .menu > button:focus-visible {
    background: var(--hs-accent-soft);
  }

  .menu span {
    font-size: 13px;
    font-weight: 600;
    color: var(--hs-ink-muted);
  }

  .csv {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
  }

  .check {
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 14px;
  }

  .row-buttons {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .export-note {
    margin: -8px 0 14px;
    color: var(--hs-ink-muted);
  }

  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px 16px;
    margin-bottom: 16px;
  }

  .segments {
    display: inline-flex;
    gap: 2px;
    padding: 4px;
    border-radius: 13px;
    background: var(--hs-line);
  }

  .segments button {
    min-height: 38px;
    padding: 0 14px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    font: inherit;
    font-size: 14px;
    font-weight: 700;
    color: var(--hs-ink-muted);
    cursor: pointer;
  }

  .segments button[aria-pressed="true"] {
    background: var(--hs-surface);
    color: var(--hs-ink);
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.14);
  }

  .segments.small button {
    min-height: 32px;
    padding: 0 10px;
    font-size: 13px;
  }

  .range {
    font-weight: 700;
    color: var(--hs-ink-muted);
  }

  .divider {
    width: 1px;
    height: 28px;
    background: var(--hs-line);
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 38px;
    padding: 0 14px;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface);
    font: inherit;
    font-size: 14px;
    font-weight: 700;
    color: var(--hs-ink);
    cursor: pointer;
  }

  .chip[aria-pressed="true"] {
    border-color: var(--hs-accent);
    background: var(--hs-accent-soft);
  }

  .custom {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    margin: -4px 0 16px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    font-weight: 800;
    color: var(--hs-ink-subtle);
  }

  .dot {
    display: inline-block;
    flex: none;
    width: 10px;
    height: 10px;
    margin-right: 6px;
    border-radius: 50%;
    vertical-align: baseline;
  }

  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 12px;
    margin-bottom: 18px;
  }

  .tile {
    padding: 16px 18px;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-lg);
    background: var(--hs-surface);
  }

  .tile p {
    margin: 0;
  }

  .label {
    font-size: 13px;
    font-weight: 800;
    color: var(--hs-ink-subtle);
  }

  .tile p.value {
    margin: 4px 0;
    font-family: var(--hs-font-display);
    font-weight: 600;
    font-size: 1.6rem;
    font-variant-numeric: tabular-nums;
  }

  .note {
    font-size: 13px;
    color: var(--hs-ink-muted);
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-bottom: 18px;
    padding: 22px;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-lg);
    background: var(--hs-surface);
  }

  .card-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
  }

  .head-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
  }

  h2 {
    margin: 0;
    font-family: var(--hs-font-display);
    font-weight: 600;
    font-size: 1.35rem;
  }

  .small-h {
    font-size: 1.1rem;
  }

  .time {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 260px;
    gap: 28px;
    align-items: start;
  }

  @media (max-width: 900px) {
    .time {
      grid-template-columns: 1fr;
    }
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
    font-size: 14px;
    font-weight: 700;
  }

  .share {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding-left: 24px;
    border-left: 1px solid var(--hs-line);
  }

  .share-h {
    align-self: flex-start;
    margin: 0;
    font-weight: 800;
  }

  .shares {
    list-style: none;
    margin: 0;
    padding: 0;
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 14px;
  }

  .shares li {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 2px;
  }

  .muted {
    color: var(--hs-ink-muted);
    font-variant-numeric: tabular-nums;
  }

  .muted b {
    color: var(--hs-ink);
  }

  .two {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
    gap: 18px;
  }

  .three {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 18px;
  }

  @media (max-width: 900px) {
    .two,
    .three {
      grid-template-columns: 1fr;
    }
  }

  .per-course {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .per-course li {
    display: grid;
    grid-template-columns: minmax(110px, 160px) 1fr auto;
    align-items: center;
    gap: 4px 12px;
  }

  .per-course .name {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .per-course small {
    font-size: 13px;
    color: var(--hs-ink-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .track {
    height: 14px;
    border-radius: 7px;
    background: var(--hs-ground);
    overflow: hidden;
  }

  .fill {
    display: block;
    height: 100%;
    min-width: 2px;
    border-radius: 7px;
  }

  .time-v {
    font-weight: 800;
    font-size: 14px;
    white-space: nowrap;
  }

  .sub-line {
    grid-column: 2 / 4;
    font-size: 13px;
    color: var(--hs-ink-muted);
  }

  .modebar {
    display: flex;
    gap: 2px;
    height: 18px;
    border-radius: 9px;
    overflow: hidden;
  }

  .modebar span {
    flex-basis: 0;
  }

  .modes {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .modes li {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .grow {
    flex: 1;
  }

  table {
    width: 100%;
    border-collapse: collapse;
  }

  th,
  td {
    padding: 9px 10px;
    border-bottom: 1px solid var(--hs-line);
    text-align: left;
    font-size: 14px;
  }

  th {
    font-size: 13px;
    color: var(--hs-ink-subtle);
  }

  .r {
    text-align: right;
  }

  .sort {
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    font-weight: 800;
    color: inherit;
    cursor: pointer;
  }

  .weeks {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .weeks li {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
  }

  .weeks small {
    font-size: 12px;
    font-weight: 700;
    color: var(--hs-ink-subtle);
  }

  .wk {
    width: 48px;
    height: 38px;
    box-sizing: border-box;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .wk svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: #ffffff;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .wk.met {
    background: var(--hs-success);
  }

  .wk.missed {
    border: 2px solid var(--hs-line);
  }

  .wk.freeze {
    background: color-mix(in srgb, #2f7fd8 18%, var(--hs-surface));
    border: 2px solid #7db3ea;
  }

  .wk.now {
    border: 2px dashed var(--hs-accent);
  }

  .primary,
  .secondary,
  .link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 14px;
    border-radius: 12px;
    font: inherit;
    font-size: 14px;
    font-weight: 800;
    cursor: pointer;
  }

  .primary {
    border: 1px solid var(--hs-accent);
    background: var(--hs-accent);
    color: var(--hs-on-accent);
  }

  .secondary {
    border: 1px solid var(--hs-line);
    background: var(--hs-surface);
    color: var(--hs-ink);
  }

  .link {
    padding: 0 4px;
    border: 0;
    background: none;
    color: var(--hs-accent-strong);
  }

  button:focus-visible {
    outline: 3px solid var(--hs-accent);
    outline-offset: 2px;
  }
</style>
