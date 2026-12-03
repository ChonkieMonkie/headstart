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

<!-- The share of focus time per course, as a donut with the total in the middle. -->
<script lang="ts">
  let {
    slices,
    size = 180,
    total,
    caption = "in total",
  }: {
    slices: { key: string; label: string; minutes: number; color: string }[];
    size?: number;
    /** Shown in the middle, such as "42 h 15". */
    total: string;
    caption?: string;
  } = $props();

  const sum = $derived(slices.reduce((a, s) => a + s.minutes, 0));
  const paths = $derived.by(() => {
    const c = size / 2;
    const R = c - 2;
    const r = R * 0.6;
    const pt = (rad: number, ang: number) => `${(c + rad * Math.cos(ang)).toFixed(2)} ${(c + rad * Math.sin(ang)).toFixed(2)}`;
    let a = -Math.PI / 2;
    return slices
      .filter((s) => s.minutes > 0)
      .map((s) => {
        const share = s.minutes / Math.max(1, sum);
        // A single slice is a full ring: two half arcs.
        const a1 = a + Math.min(share, 0.9999) * Math.PI * 2;
        const big = a1 - a > Math.PI ? 1 : 0;
        const d = `M${pt(R, a)} A${R} ${R} 0 ${big} 1 ${pt(R, a1)} L${pt(r, a1)} A${r} ${r} 0 ${big} 0 ${pt(r, a)} Z`;
        a = a + share * Math.PI * 2;
        return { key: s.key, d, color: s.color, title: `${s.label}: ${Math.round(share * 100)}%` };
      });
  });
</script>

<svg
  viewBox="0 0 {size} {size}"
  width={size}
  height={size}
  role="img"
  aria-label="Share of focus time: {slices.map((s) => `${s.label} ${Math.round((s.minutes / Math.max(1, sum)) * 100)}%`).join(', ')}"
>
  {#if sum === 0}
    <circle cx={size / 2} cy={size / 2} r={size / 2 - 2 - (size / 2 - 2) * 0.2} fill="none" stroke="var(--hs-line)" stroke-width={(size / 2 - 2) * 0.4} />
  {/if}
  {#each paths as p (p.key)}
    <path d={p.d} fill={p.color} stroke="var(--hs-surface)" stroke-width="2" stroke-linejoin="round"><title>{p.title}</title></path>
  {/each}
  <text x={size / 2} y={size / 2} text-anchor="middle" class="total" font-size={size * 0.12}>{total}</text>
  <text x={size / 2} y={size / 2 + size * 0.1} text-anchor="middle" class="cap" font-size={size * 0.065}>{caption}</text>
</svg>

<style>
  svg {
    flex: none;
    display: block;
  }

  .total {
    font-family: var(--hs-font-display);
    font-weight: 600;
    fill: var(--hs-ink);
  }

  .cap {
    font-weight: 700;
    fill: var(--hs-ink-muted);
  }
</style>
