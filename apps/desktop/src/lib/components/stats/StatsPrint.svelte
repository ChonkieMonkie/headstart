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
  The PDF summary: every section of Stats, in the same order and colours, on
  two A4 pages. Only shown when printing; the system print dialog saves it as
  a PDF. Always in the light theme, since it is meant for paper.
-->
<script lang="ts">
  import { formatMinutes, type StatsReport } from "@headstart/core";
  import Donut from "./Donut.svelte";
  import StackedBars from "./StackedBars.svelte";
  import TrendLine from "./TrendLine.svelte";
  import { MODE_COLORS, MODE_LABELS } from "$lib/modes.ts";

  let {
    report,
    rangeLabel,
    coursesLabel,
    colorOf,
    nameOf,
    fullNameOf,
    taskTitle,
    labelOf,
    examLabelOf,
    tiles,
  }: {
    report: StatsReport;
    rangeLabel: string;
    coursesLabel: string;
    colorOf: (courseId: string | null) => string;
    nameOf: (courseId: string | null) => string;
    fullNameOf: (courseId: string | null) => string;
    taskTitle: (taskId: string) => string;
    labelOf: (key: string, index: number) => string;
    examLabelOf: (examDate: string | null) => string;
    tiles: { title: string; value: string; note: string }[];
  } = $props();

  const made = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(Date.now());
  const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
  const lastDay = (t: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(t);

  /** Moves the sheet to the end of <body>, so print styles can hide everything else. */
  function toBody(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }
</script>

<div class="print-sheet" use:toBody aria-hidden="true">
  <section class="page">
    <header><strong>Study summary</strong><span>Headstart · {rangeLabel} · {coursesLabel}</span></header>
    <div class="tiles">
      {#each tiles as t (t.title)}
        <div class="tile"><span>{t.title}</span><b>{t.value}</b><small>{t.note}</small></div>
      {/each}
    </div>
    <div class="sec">
      <h3>Focus per {report.grouping}, by course</h3>
      <StackedBars buckets={report.buckets} {colorOf} {nameOf} {labelOf} height={120} print />
      <div class="legend">
        {#each report.byCourse as c (c.courseId ?? "none")}<span><i style:background={colorOf(c.courseId)}></i>{nameOf(c.courseId)}</span>{/each}
      </div>
    </div>
    <div class="split">
      <div class="sec">
        <h3>Share of focus time</h3>
        <Donut
          size={112}
          total={formatMinutes(report.focusMinutes)}
          slices={report.byCourse.map((c) => ({ key: c.courseId ?? "none", label: nameOf(c.courseId), minutes: c.minutes, color: colorOf(c.courseId) }))}
        />
        <ul class="shares">
          {#each report.byCourse as c (c.courseId ?? "none")}
            <li><i style:background={colorOf(c.courseId)}></i><span>{nameOf(c.courseId)}</span><b>{pct(report.focusMinutes ? c.minutes / report.focusMinutes : null)}</b></li>
          {/each}
        </ul>
      </div>
      <div class="sec">
        <h3>Per course</h3>
        <table>
          <thead><tr><th>Course</th><th class="r">Focus</th><th class="r">Sessions</th><th class="r">Remembered</th><th class="r">Exam</th></tr></thead>
          <tbody>
            {#each report.byCourse as c (c.courseId ?? "none")}
              <tr>
                <td><i style:background={colorOf(c.courseId)}></i>{fullNameOf(c.courseId)}</td>
                <td class="r">{formatMinutes(c.minutes)}</td>
                <td class="r">{c.sessions}</td>
                <td class="r">{c.reviews ? pct(c.remembered / c.reviews) : "–"}</td>
                <td class="r">{examLabelOf(c.examDate)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>
    <div class="sec">
      <h3>How you studied</h3>
      <div class="modebar">
        {#each report.modes as m (m.mode ?? "none")}<span style:flex-grow={m.minutes} style:background={MODE_COLORS[m.mode ?? "none"]}></span>{/each}
      </div>
      <div class="legend">
        {#each report.modes as m (m.mode ?? "none")}
          <span><i style:background={MODE_COLORS[m.mode ?? "none"]}></i>{m.mode ? MODE_LABELS[m.mode].name : "Not picked"} <b>{pct(report.focusMinutes ? m.minutes / report.focusMinutes : null)}</b></span>
        {/each}
      </div>
    </div>
    <footer><span>Made with Headstart on {made}. Counted from the sessions saved on this computer.</span><span>1 / 2</span></footer>
  </section>

  <section class="page">
    <header><strong>Study summary, details</strong><span>Headstart · {rangeLabel} · {coursesLabel}</span></header>
    <div class="sec">
      <h3>Per task</h3>
      <table>
        <thead><tr><th>Task</th><th>Course</th><th class="r">Sessions</th><th class="r">Focus time</th><th class="r">To-dos done</th><th class="r">Last studied</th></tr></thead>
        <tbody>
          {#each report.tasks.slice(0, 8) as t (t.taskId)}
            <tr>
              <td><b>{taskTitle(t.taskId)}</b></td>
              <td><i style:background={colorOf(t.courseId)}></i>{nameOf(t.courseId)}</td>
              <td class="r">{t.sessions}</td>
              <td class="r">{formatMinutes(t.minutes)}</td>
              <td class="r">{t.todosDone} of {t.todosTotal}</td>
              <td class="r">{lastDay(t.lastStudied)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if report.tasks.length > 8}<small>The 8 most studied of {report.tasks.length} tasks. The CSV export has all of them.</small>{/if}
    </div>
    <div class="sec">
      <h3>Per week</h3>
      <div class="trends">
        <div><span>On-time starts</span><TrendLine values={report.trends.map((t) => t.onTimeRate)} min={0} max={1} color="#5b4bd6" format={pct} label="On-time starts per week" height={80} /></div>
        <div><span>Focus rating</span><TrendLine values={report.trends.map((t) => t.averageRating)} min={1} max={5} color="#e8890c" format={(v) => v.toFixed(1)} label="Focus rating per week" height={80} /></div>
        <div><span>Remembered</span><TrendLine values={report.trends.map((t) => t.rememberedRate)} min={0} max={1} color="#2f9e6e" format={pct} label="Reviews remembered per week" height={80} /></div>
      </div>
    </div>
    <div class="sec">
      <h3>Weeks with your goal met</h3>
      <div class="weeks">
        {#each report.weeks as w (w.week)}<span class="wk {w.result}"></span>{/each}
      </div>
      <small>{report.weeksMet} of {report.weeksCounted} · best run {report.bestRun} · green: met · outlined: missed · blue: kept by a freeze · dashed: this week</small>
    </div>
    <div class="sec">
      <h3>Your weeks</h3>
      <small>{report.reflections} {report.reflections === 1 ? "reflection" : "reflections"} written in this range. Their text is in the CSV export when you include your notes.</small>
    </div>
    <footer><span>Made with Headstart on {made}. Counted from the sessions saved on this computer.</span><span>2 / 2</span></footer>
  </section>
</div>

<style>
  .print-sheet {
    display: none;
  }

  @media print {
    :global(body > *:not(.print-sheet)) {
      display: none !important;
    }

    :global(html),
    :global(body) {
      background: #ffffff !important;
    }

    @page {
      size: A4;
      margin: 0;
    }

    .print-sheet {
      display: block;
      /* Paper is always light, whatever the app's theme. */
      --hs-ink: #1b2236;
      --hs-ink-muted: #4a5370;
      --hs-ink-subtle: #5a6378;
      --hs-ink-disabled: #8a93a6;
      --hs-surface: #ffffff;
      --hs-line: #e2e6ef;
      --hs-accent: #5b4bd6;
      color: var(--hs-ink);
      background: #ffffff;
      font-family: var(--hs-font-body, "Nunito", system-ui, sans-serif);
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
  }

  .page {
    box-sizing: border-box;
    width: 210mm;
    height: 296mm;
    padding: 14mm 14mm 10mm;
    display: flex;
    flex-direction: column;
    gap: 5mm;
    break-after: page;
    overflow: hidden;
  }

  .page:last-child {
    break-after: auto;
  }

  header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding-bottom: 3mm;
    border-bottom: 2px solid #5b4bd6;
  }

  header strong {
    font-family: var(--hs-font-display);
    font-weight: 600;
    font-size: 19pt;
  }

  header span,
  footer,
  small {
    font-size: 8.5pt;
    color: var(--hs-ink-subtle);
  }

  footer {
    margin-top: auto;
    display: flex;
    justify-content: space-between;
  }

  h3 {
    margin: 0 0 1.5mm;
    font-size: 10pt;
    font-weight: 800;
  }

  .tiles {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 2.5mm;
  }

  .tile {
    display: flex;
    flex-direction: column;
    padding: 2mm 3mm;
    border: 1px solid var(--hs-line);
    border-radius: 3mm;
  }

  .tile span {
    font-size: 8pt;
    font-weight: 800;
    color: var(--hs-ink-subtle);
  }

  .tile b {
    font-family: var(--hs-font-display);
    font-weight: 600;
    font-size: 14pt;
  }

  .tile small {
    font-size: 7.5pt;
    color: var(--hs-ink-muted);
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 1mm 4mm;
    font-size: 8.5pt;
  }

  i {
    display: inline-block;
    width: 2.4mm;
    height: 2.4mm;
    margin-right: 1.5mm;
    border-radius: 50%;
    vertical-align: middle;
  }

  .split {
    display: grid;
    grid-template-columns: 42mm 1fr;
    gap: 6mm;
  }

  .shares {
    list-style: none;
    margin: 2mm 0 0;
    padding: 0;
    font-size: 8.5pt;
  }

  .shares li {
    display: flex;
    align-items: center;
  }

  .shares span {
    flex: 1;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 8.5pt;
  }

  th {
    text-align: left;
    font-size: 7.5pt;
    color: var(--hs-ink-subtle);
    border-bottom: 1px solid var(--hs-line);
    padding: 1mm 1.5mm;
  }

  td {
    padding: 1mm 1.5mm;
  }

  .r {
    text-align: right;
  }

  .modebar {
    display: flex;
    gap: 2px;
    height: 3mm;
    border-radius: 1.5mm;
    overflow: hidden;
    margin-bottom: 2mm;
  }

  .modebar span {
    flex-basis: 0;
  }

  .trends {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 3mm;
  }

  .trends > div {
    padding: 2mm;
    border: 1px solid var(--hs-line);
    border-radius: 3mm;
    font-size: 8.5pt;
    font-weight: 800;
  }

  .weeks {
    display: flex;
    flex-wrap: wrap;
    gap: 1.2mm;
    margin-bottom: 1.5mm;
  }

  .wk {
    width: 7mm;
    height: 5mm;
    box-sizing: border-box;
    border-radius: 1.5mm;
  }

  .wk.met {
    background: #1f8a5b;
  }

  .wk.missed {
    border: 1.5px solid #c9cfdd;
  }

  .wk.freeze {
    background: #dcebfa;
    border: 1.5px solid #7db3ea;
  }

  .wk.now {
    border: 1.5px dashed #5b4bd6;
  }
</style>
