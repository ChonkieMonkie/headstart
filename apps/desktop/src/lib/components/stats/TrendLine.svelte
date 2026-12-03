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

<!-- One number per week as a line, such as the on-time rate. Weeks without a value leave a gap. -->
<script lang="ts">
  let {
    values,
    min,
    max,
    color,
    format,
    label,
    height = 120,
  }: {
    values: (number | null)[];
    min: number;
    max: number;
    color: string;
    format: (v: number) => string;
    label: string;
    height?: number;
  } = $props();

  const W = 300;
  const pts = $derived(
    values.map((v, i) =>
      v === null
        ? null
        : {
            x: 42 + (values.length === 1 ? 0.5 : i / (values.length - 1)) * (W - 52),
            y: 8 + (1 - (Math.min(max, Math.max(min, v)) - min) / (max - min)) * (height - 28),
            v,
          },
    ),
  );
  const d = $derived.by(() => {
    let out = "";
    let pen = false;
    for (const p of pts) {
      if (!p) {
        pen = false;
        continue;
      }
      out += `${pen ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)} `;
      pen = true;
    }
    return out;
  });
  const last = $derived([...pts].reverse().find((p) => p !== null) ?? null);
  const first = $derived(pts.find((p) => p !== null) ?? null);
</script>

<svg viewBox="0 0 {W} {height}" width="100%" role="img" aria-label="{label}{first && last ? `, from ${format(first.v)} to ${format(last.v)}` : ', no data yet'}">
  {#each [min, (min + max) / 2, max] as v (v)}
    {@const y = 8 + (1 - (v - min) / (max - min)) * (height - 28)}
    <line x1="42" x2={W - 10} y1={y} y2={y} stroke="var(--hs-line)" />
    <text x="36" y={y + 4} text-anchor="end" class="axis">{format(v)}</text>
  {/each}
  <path {d} fill="none" stroke={color} stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />
  {#each pts as p, i (i)}
    {#if p}
      <circle cx={p.x} cy={p.y} r={p === last ? 4.5 : 3} fill={p === last ? color : "var(--hs-surface)"} stroke={color} stroke-width="2"><title>{format(p.v)}</title></circle>
    {/if}
  {/each}
  {#if !first}
    <text x={W / 2} y={height / 2} text-anchor="middle" class="axis">No data in this range yet</text>
  {/if}
</svg>

<style>
  .axis {
    font-size: 11px;
    fill: var(--hs-ink-subtle);
  }
</style>
