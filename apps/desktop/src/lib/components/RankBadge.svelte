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

<!-- A rank as a small shield: the colour says the tier (stone, copper, silver, blue, gold, purple, Legend), the mark the step inside it. -->
<script lang="ts">
  import { ranks } from "@headstart/content";

  let { rankId, size = 34, glow = false }: { rankId: string; size?: number; glow?: boolean } = $props();

  // Fill and edge per rank, in the order of ranks.json.
  const COLOURS: Record<string, [string, string]> = {
    newcomer: ["#A7B0C2", "#6F788C"],
    starter: ["#D08F5E", "#8E5630"],
    regular: ["#B8733A", "#76451C"],
    focused: ["#9DB3D1", "#5A7397"],
    dedicated: ["#7896C4", "#45628F"],
    scholar: ["#4F79C9", "#2C4F94"],
    expert: ["#E8BC45", "#9C7712"],
    master: ["#DE9A1F", "#91600A"],
    grandmaster: ["#7B61E8", "#4A35AE"],
    legend: ["legend", "#5B3FC0"],
  };

  const uid = $props.id();
  const index = $derived(Math.max(0, ranks.findIndex((r) => r.id === rankId)));
  const colours = $derived(COLOURS[rankId] ?? ["#A7B0C2", "#6F788C"]);
  const fill = $derived(colours[0]);
  const edge = $derived(colours[1]);
  const CY = 22;

  const chevron = (y: number) => `M13 ${y} L20 ${y - 5} L27 ${y}`;
  const chevrons = (n: number) => {
    const top = CY - ((n - 1) * 5.5) / 2 + 2.5;
    return Array.from({ length: n }, (_, i) => chevron(top + i * 5.5));
  };
  function star(cx: number, cy: number, r: number): string {
    const pts: string[] = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? r * 0.45 : r;
      pts.push(`${(cx + rr * Math.cos(a)).toFixed(2)} ${(cy + rr * Math.sin(a)).toFixed(2)}`);
    }
    return `M${pts.join(" L")} Z`;
  }
  const crown = (cy: number) =>
    `M11.5 ${cy + 5} L11.5 ${cy - 4} L15.8 ${cy} L20 ${cy - 7.5} L24.2 ${cy} L28.5 ${cy - 4} L28.5 ${cy + 5} Z`;

  // The mark: a dot, then chevrons inside each colour band, then stars and crowns.
  const lines = $derived([[], [1], [2], [1], [2], [3]][index]?.flatMap((n) => chevrons(n)) ?? []);
  const shapes = $derived(
    index === 6
      ? [star(20, CY, 8.5)]
      : index === 7
        ? [star(14.5, CY + 1, 5.6), star(25.5, CY + 1, 5.6)]
        : index === 8
          ? [crown(CY)]
          : index >= 9
            ? [crown(CY + 1.5), star(20, CY - 8.5, 3.4)]
            : [],
  );
</script>

<svg viewBox="0 0 40 44" width={size} height={Math.round(size * 1.1)} aria-hidden="true" class="badge">
  {#if fill === "legend"}
    <defs>
      <linearGradient id="legend-{uid}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#8A6CF0" />
        <stop offset="1" stop-color="#F28F29" />
      </linearGradient>
    </defs>
  {/if}
  {#if glow && index >= 9}<circle cx="20" cy={CY} r="21" fill="#F7C873" opacity="0.35" />{/if}
  <path
    d="M20 2.5 L35.5 8.5 V20.5 C35.5 31 28.5 38 20 41.5 C11.5 38 4.5 31 4.5 20.5 V8.5 Z"
    fill={fill === "legend" ? `url(#legend-${uid})` : fill}
    stroke={edge}
    stroke-width="2"
    stroke-linejoin="round"
  />
  <path d="M20 6.5 L32 11 V20.5 C32 28.7 26.7 34.4 20 37.4" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1.6" stroke-linecap="round" />
  {#if index === 0}<circle cx="20" cy={CY} r="3.6" fill="#FFFFFF" />{/if}
  {#each lines as d, i (i)}
    <path {d} fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
  {/each}
  {#each shapes as d, i (i)}
    <path {d} fill="#FFFFFF" stroke="rgba(27,34,54,.25)" stroke-width="0.8" stroke-linejoin="round" />
  {/each}
</svg>

<style>
  .badge {
    flex: none;
    overflow: visible;
    display: block;
  }
</style>
