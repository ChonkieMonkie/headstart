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

<!-- Shown over every screen when a change could not be saved, so a failed save is never silent. -->
<script lang="ts">
  import type { Study } from "#lib/study.svelte.ts";

  let { study }: { study: Study } = $props();
</script>

<div class="save-error" role="alert">
  <div>
    <strong>A change could not be saved</strong>
    <p>Everything saved before is safe. Check that the disk is not full, then try again.</p>
    <small>{study.saveError}</small>
  </div>
  <button type="button" onclick={() => (study.saveError = null)}>Dismiss</button>
</div>

<style>
  .save-error {
    position: fixed;
    z-index: 950;
    left: 50%;
    bottom: 20px;
    transform: translateX(-50%);
    display: flex;
    gap: 16px;
    align-items: center;
    width: max-content;
    max-width: min(560px, calc(100vw - 24px));
    box-sizing: border-box;
    padding: 14px 16px;
    border: 1px solid var(--hs-danger);
    border-radius: var(--hs-radius-md);
    background: var(--hs-surface);
    color: var(--hs-ink);
    box-shadow: var(--hs-shadow-pop);
  }

  strong {
    color: var(--hs-danger-strong);
  }

  p {
    margin: 2px 0;
    line-height: 1.4;
  }

  small {
    color: var(--hs-ink-subtle);
    overflow-wrap: anywhere;
  }

  button {
    flex: none;
    min-height: 40px;
    padding: 0 14px;
    border: 1px solid var(--hs-line);
    border-radius: 12px;
    background: var(--hs-surface);
    color: var(--hs-ink);
    font: inherit;
    font-weight: 800;
    cursor: pointer;
  }
</style>
