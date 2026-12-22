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

<!-- Focus per day or week, stacked by course, with a tooltip per column. -->
<script lang="ts">
  import { formatMinutes, type StatsBucket } from "@headstart/core";
  import { labelledColumns } from "#lib/chartLabels.ts";

  let {
    buckets,
    colorOf,
    nameOf,
    labelOf,
    labelGap = 60,
    height = 220,
    print = false,
  }: {
    buckets: StatsBucket[];
    colorOf: (courseId: string | null) => string;
    nameOf: (courseId: string | null) => string;
    /** The label under a column, or (with index -1) its full name. */
    labelOf: (key: string, index: number) => string;
    /** The least distance between two labels, in pixels. */
    labelGap?: number;
    height?: number;
    /** A still picture for the PDF: no hover, smaller text. */
    print?: boolean;
  } = $props();

  let hovered = $state<number | null>(null);
  let width = $state(0);
  /** The chart's width on an A4 page. It cannot be measured: the page only shows while printing. */
  const PRINT_WIDTH = 640;
  const labelled = $derived(labelledColumns(buckets.length, print ? PRINT_WIDTH : width, labelGap));
  const peak = $derived(Math.max(60, ...buckets.map((b) => b.minutes)));
  /** Grid lines at whole hours, at most four. */
  const lines = $derived.by(() => {
    const hours = Math.ceil(peak / 60);
    const step = Math.max(1, Math.ceil(hours / 4));
    return Array.from({ length: Math.floor(hours / step) + 1 }, (_, i) => i * step * 60).filter((m) => m <= peak);
  });
</script>

<div class="chart" class:print style:--h="{height}px">
  <div class="grid" aria-hidden="true">
    {#each lines as m (m)}
      <span class="line" style:bottom="{(m / peak) * 100}%"><span>{m / 60} h</span></span>
    {/each}
  </div>
  <div class="cols" bind:clientWidth={width} role="group" aria-label="Focus over time, by course">
    {#each buckets as bucket, i (bucket.key)}
      <button
        type="button"
        class="col"
        tabindex={print ? -1 : 0}
        aria-label="{labelOf(bucket.key, -1)}: {formatMinutes(bucket.minutes)}"
        onpointerenter={() => (hovered = i)}
        onpointerleave={() => (hovered = null)}
        onfocus={() => (hovered = i)}
        onblur={() => (hovered = null)}
      >
        {#if hovered === i && !print}
          <span class="tip" role="presentation">
            <strong>{labelOf(bucket.key, -1)} · {formatMinutes(bucket.minutes)}</strong>
            {#each bucket.byCourse.filter((c) => c.minutes > 0) as share (share.courseId ?? "none")}
              <span><i style:background={colorOf(share.courseId)}></i>{nameOf(share.courseId)} {formatMinutes(share.minutes)}</span>
            {/each}
          </span>
        {/if}
        <span class="stack" style:height="{(bucket.minutes / peak) * 100}%">
          {#each bucket.byCourse.filter((c) => c.minutes > 0) as share (share.courseId ?? "none")}
            <span class="seg" style:flex-grow={share.minutes} style:background={colorOf(share.courseId)}></span>
          {/each}
        </span>
        {#if labelled.has(i)}<span class="label">{labelOf(bucket.key, i)}</span>{/if}
      </button>
    {/each}
  </div>
</div>

<style>
  .chart {
    position: relative;
    height: var(--h);
    margin: 6px 0 26px 40px;
  }

  .grid {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .line {
    position: absolute;
    left: 0;
    right: 0;
    border-top: 1px solid var(--hs-line);
  }

  .line span {
    position: absolute;
    left: -40px;
    width: 34px;
    top: -8px;
    text-align: right;
    font-size: 12px;
    color: var(--hs-ink-subtle);
  }

  .cols {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: stretch;
    gap: 2px;
  }

  .col {
    position: relative;
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: inherit;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    border-radius: 6px;
    cursor: default;
  }

  .col:hover,
  .col:focus-visible {
    background: color-mix(in srgb, var(--hs-ink) 5%, transparent);
  }

  .col:focus-visible {
    outline: 3px solid var(--hs-accent);
  }

  .stack {
    width: min(70%, 34px);
    display: flex;
    flex-direction: column-reverse;
    gap: 2px;
    border-radius: 4px 4px 0 0;
    overflow: hidden;
  }

  .seg {
    flex-basis: 0;
    min-height: 2px;
  }

  .label {
    position: absolute;
    bottom: -22px;
    font-size: 12px;
    font-weight: 700;
    color: var(--hs-ink-subtle);
    white-space: nowrap;
  }

  .tip {
    position: absolute;
    bottom: calc(100% - 20px);
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--hs-ink);
    color: var(--hs-surface);
    font-size: 12.5px;
    text-align: left;
    white-space: nowrap;
    pointer-events: none;
  }

  .tip i {
    display: inline-block;
    width: 8px;
    height: 8px;
    margin-right: 6px;
    border-radius: 50%;
  }

  .print {
    margin-left: 28px;
    margin-bottom: 18px;
  }

  .print .line span {
    left: -28px;
    width: 24px;
    font-size: 8.5px;
  }

  .print .label {
    bottom: -16px;
    font-size: 8.5px;
  }

  .print .stack {
    width: min(70%, 20px);
  }
</style>
