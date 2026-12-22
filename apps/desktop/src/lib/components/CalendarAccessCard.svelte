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
  On Today, when Apple Calendar sync was on but macOS no longer gives access
  (an update resets the permission). Nothing is asked without a click: Allow
  shows the macOS prompt. Plans are kept and sync again once access is back.
  The same card tells when the calendar for sessions is gone, and asks before
  several sessions are cancelled because their events are gone.
-->
<script lang="ts">
  import type { AppleSync } from "#lib/applecal.svelte.ts";
  import { clockTime, shortDate } from "#lib/format.ts";

  let { apple }: { apple: AppleSync } = $props();

  let busy = $state(false);
  let error = $state<string | null>(null);
  const denied = $derived(apple.status === "denied" || apple.status === "restricted");

  async function allow(): Promise<void> {
    busy = true;
    error = await apple.connect();
    busy = false;
  }

  async function answer(cancel: boolean): Promise<void> {
    busy = true;
    await (cancel ? apple.cancelGone() : apple.restoreGone());
    busy = false;
  }
</script>

{#snippet icon()}
  <span class="icon" aria-hidden="true">
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M4 10h16M9 3v4M15 3v4" /></svg>
  </span>
{/snippet}

{#if apple.on && apple.calendarGone}
  <section class="card access" aria-labelledby="cal-gone-h">
    {@render icon()}
    <div class="body">
      <h2 id="cal-gone-h">Calendar sync is paused</h2>
      <p>
        The calendar for your sessions is gone from Apple Calendar. Your plan is safe. Pick a calendar in Settings to
        start again, or wait if you signed out of iCloud for a moment.
      </p>
      <div class="actions">
        <a class="button primary" href="/settings">Open Settings</a>
        <button type="button" class="secondary" onclick={() => apple.disconnect()}>Turn sync off</button>
      </div>
    </div>
  </section>
{:else if apple.on && apple.gone.length > 0}
  <section class="card access" aria-labelledby="cal-ask-h">
    {@render icon()}
    <div class="body">
      <h2 id="cal-ask-h">{apple.gone.length === 1 ? "A session is" : `${apple.gone.length} sessions are`} gone from Calendar</h2>
      <p>They are still planned in Headstart. Did you delete them on purpose?</p>
      <ul>
        {#each apple.gone.slice(0, 4) as block (block.key)}
          <li><strong>{block.title}</strong> · {shortDate(block.start)}, {clockTime(block.start)}</li>
        {/each}
        {#if apple.gone.length > 4}<li>and {apple.gone.length - 4} more</li>{/if}
      </ul>
      <div class="actions">
        <button type="button" class="primary" disabled={busy} onclick={() => answer(false)}>Put them back</button>
        <button type="button" class="secondary" disabled={busy} onclick={() => answer(true)}>Cancel them here too</button>
      </div>
    </div>
  </section>
{:else if apple.accessLost}
  <section class="card access" aria-labelledby="cal-access-h">
    {@render icon()}
    <div class="body">
      <h2 id="cal-access-h">Allow calendar access again</h2>
      {#if denied}
        <p>
          macOS no longer lets Headstart use your calendar. Allow it in System Settings, Privacy &amp; Security,
          Calendars, then come back. Your plans are safe and sync again as soon as access is back.
        </p>
      {:else}
        <p>
          {apple.updated ? "Headstart was updated, and macOS asks for calendar access again after an update." : "macOS no longer gives Headstart access to your calendar."}
          Your plans are safe; they sync again as soon as you allow it.
        </p>
      {/if}
      {#if error && !denied}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        {#if !denied}
          <button type="button" class="primary" disabled={busy} onclick={allow}>Allow</button>
        {/if}
        <button type="button" class="secondary" onclick={() => apple.disconnect()}>Turn sync off</button>
      </div>
    </div>
  </section>
{/if}

<style>
  .access {
    display: flex;
    gap: 14px;
    align-items: flex-start;
    margin-bottom: 18px;
    padding: 20px 22px;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-lg);
    background: var(--hs-surface);
  }

  .icon {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: var(--hs-warning-soft);
  }

  .icon svg {
    width: 22px;
    height: 22px;
    fill: none;
    stroke: var(--hs-warning-strong);
    stroke-width: 2;
    stroke-linecap: round;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  h2 {
    margin: 0;
    font-family: var(--hs-font-display);
    font-weight: 600;
    font-size: 1.2rem;
  }

  p {
    margin: 0;
    line-height: 1.5;
    color: var(--hs-ink-muted);
  }

  ul {
    margin: 0;
    padding-left: 18px;
    line-height: 1.6;
    color: var(--hs-ink-muted);
  }

  .error {
    color: var(--hs-danger);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 4px;
  }

  button,
  .button {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 16px;
    border-radius: 12px;
    font: inherit;
    font-weight: 800;
    text-decoration: none;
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

  button:focus-visible,
  .button:focus-visible {
    outline: 3px solid var(--hs-accent);
    outline-offset: 2px;
  }
</style>
