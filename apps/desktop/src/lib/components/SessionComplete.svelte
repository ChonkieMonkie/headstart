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

<!-- Shown when a session ends: what it earned, then recall, a focus rating and the next step. Every field is optional. -->
<script lang="ts">
  import { untrack } from "svelte";
  import { formatDuration, WORK_MODES, type WorkMode } from "@headstart/core";
  import { Mascot, MASCOT_TINTS } from "@headstart/ui";
  import { goto } from "$app/navigation";
  import { plural } from "#lib/format.ts";
  import { courseLabel } from "#lib/options.ts";
  import type { Study } from "#lib/study.svelte.ts";
  import { MODE_LABELS } from "#lib/modes.ts";
  import MathField from "./MathField.svelte";
  import PlaqueNews from "./PlaqueNews.svelte";
  import MathText from "./MathText.svelte";

  let { study }: { study: Study } = $props();

  // The completion does not change while this screen is open.
  const done = untrack(() => study.session.completion);
  const RATINGS = ["Scattered", "Distracted", "Okay", "Focused", "In the zone"];

  let recall = $state("");
  let question = $state("");
  let mode = $state<WorkMode | null>(untrack(() => (done ? (study.state?.sessions.get(done.sessionId)?.mode ?? null) : null)));
  let changingMode = $state(false);
  let rating = $state<number | null>(null);
  let nextTodo = $state("");
  let ticked = $state(new Set((done?.todos ?? []).filter((t) => t.done).map((t) => t.id)));
  let taskDone = $state(false);
  let error = $state<string | null>(null);
  let saving = $state(false);

  const recallCounts = $derived(done ? recall.trim().length >= done.minRecallChars : false);
  const level = $derived(study.summary?.level);

  const headline = $derived.by(() => {
    if (!done) return "";
    const what = done.course ? ` on ${courseLabel(done.course)}` : "";
    const streak =
      done.onTime && done.onTimeStreak > 1
        ? ` That is ${plural(done.onTimeStreak, "on-time start")} in a row.`
        : done.onTime
          ? " You started on time."
          : "";
    return `${plural(done.focusMinutes, "minute")}${what}.${streak}`;
  });

  /** Ideas for the question, from what was ticked off: "What was the key step in "5.7 d"?" */
  const ideas = $derived(
    (done?.todos ?? [])
      .filter((t) => ticked.has(t.id))
      .slice(0, 2)
      .map((t) => `What was the key step in "${t.text.trim().replace(/[.?!:;,]+$/, "")}"?`),
  );

  function tick(id: string, on: boolean): void {
    const next = new Set(ticked);
    if (on) next.add(id);
    else next.delete(id);
    ticked = next;
  }

  async function save(thenOpenCrate = false): Promise<void> {
    if (saving) return;
    saving = true;
    try {
      error = await study.session.saveCompletion({ recall, question, mode, rating, done: ticked, nextTodo, taskDone });
    } catch (failure) {
      // Never leave the buttons switched off: say what went wrong, so saving
      // can be tried again (or the notes skipped).
      error = `Could not save everything: ${failure instanceof Error ? failure.message : String(failure)}. Try again, or skip the notes.`;
    } finally {
      saving = false;
    }
    if (!error && thenOpenCrate) await goto("/crates");
  }
</script>

{#if done}
  <main class="complete" aria-labelledby="complete-h">
    <div class="column">
      <header>
        {#if study.buddy.look && study.buddy.mascot}
          <div class="buddy" style:background={MASCOT_TINTS[study.buddy.mascot]}>
            <Mascot look={study.buddy.look} mood="celebrate" size={140} />
          </div>
        {/if}
        <div>
          <h1 id="complete-h">Session complete!</h1>
          <p class="lead">{headline}</p>
        </div>
      </header>

      <PlaqueNews {study} />

      <section class="card" aria-label="What you earned">
        <ul class="earned">
          <li><span>Focus session</span><strong>+{done.baseXp} XP</strong></li>
          {#if done.onTimeXp > 0}
            <li><span>Started on time</span><strong>+{done.onTimeXp} XP</strong></li>
          {/if}
          {#if done.distractionFreeXp > 0}
            <li><span>No distractions</span><strong>+{done.distractionFreeXp} XP</strong></li>
          {/if}
          <li class:muted={!recallCounts}>
            <span>Recall written</span>
            <strong>{recallCounts ? `+${done.recallBonusXp} XP` : "Write a few lines"}</strong>
          </li>
        </ul>
        {#if level}
          <div class="level">
            <div class="level-row">
              <span>Level {level.level}</span>
              <span>{level.xpIntoLevel} / {level.xpForNextLevel} XP</span>
            </div>
            <div class="bar" aria-hidden="true">
              <div class="bar-fill" style:width="{(level.xpIntoLevel / level.xpForNextLevel) * 100}%"></div>
            </div>
          </div>
        {/if}
        <p class="crate">
          {#if done.crateEarned}
            <strong>Study Crate earned!</strong> Save below and open it right away, or later from Crates.
          {:else}
            Next Study Crate: {study.summary?.crateProgress ?? 0} of {study.summary?.crateEvery ?? 3} sessions
          {/if}
        </p>
      </section>

      <form
        class="card"
        onsubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div class="field">
          <h2 id="recall-h">What do you remember?</h2>
          <p class="hint" id="recall-hint">
            Write down everything you can recall from this session, without looking. A minute is
            enough. This is the step that makes it stick.
          </p>
          <MathField bind:value={recall} rows={5} labelledby="recall-h" describedby="recall-hint" />
        </div>

        {#if recall.trim()}
          <div class="field question">
            <label for="question-in">
              <h2>A question for future you <small>Optional</small></h2>
              <span class="hint">What should you be able to answer in three days? It becomes the front of the review, and the note above is the answer.</span>
            </label>
            <input id="question-in" type="text" bind:value={question} maxlength="240" placeholder="Why could 5.7 d be solved without expanding the determinant?" />
            {#if ideas.length > 0 && !question}
              <div class="ideas">
                <span>Ideas from what you did:</span>
                {#each ideas as idea (idea)}
                  <button type="button" class="idea" onclick={() => (question = idea)}><MathText text={idea} /></button>
                {/each}
              </div>
            {/if}
          </div>
        {/if}

        <div class="field mode-row">
          <h2 id="mode-h">What kind of studying was it?</h2>
          {#if changingMode || !mode}
            <div class="modes" role="radiogroup" aria-labelledby="mode-h">
              {#each WORK_MODES as m (m)}
                <button type="button" role="radio" aria-checked={mode === m} class="mode" onclick={() => { mode = mode === m ? null : m; changingMode = false; }}>
                  <strong>{MODE_LABELS[m].name}</strong><span>{MODE_LABELS[m].hint}</span>
                </button>
              {/each}
            </div>
          {:else}
            <p class="mode-now"><span class="chip">{MODE_LABELS[mode].name}</span> <button type="button" class="link" onclick={() => (changingMode = true)}>Change</button></p>
          {/if}
        </div>

        <fieldset class="field">
          <legend><h2>How focused were you?</h2></legend>
          <div class="ratings">
            {#each RATINGS as label, i (label)}
              <button
                type="button"
                class="rating"
                aria-pressed={rating === i + 1}
                onclick={() => (rating = rating === i + 1 ? null : i + 1)}
              >
                <span class="rating-n">{i + 1}</span>
                <span class="rating-label">{label}</span>
              </button>
            {/each}
          </div>
        </fieldset>

        {#if done.todos.length > 0}
          <fieldset class="field">
            <legend><h2>What did you get done?</h2></legend>
            <p class="hint">Tick what you finished. The rest goes back to the course's to-do list.</p>
            <ul class="todo-list">
              {#each done.todos as todo (todo.id)}
                <li>
                  <label class="check">
                    <input type="checkbox" checked={ticked.has(todo.id)} onchange={(e) => tick(todo.id, e.currentTarget.checked)} />
                    <span>
                      <MathText text={todo.text} />
                      {#if todo.taskId && todo.taskId !== done.task?.id && study.task(todo.taskId)}<small class="todo-task">{study.task(todo.taskId)?.title}</small>{/if}
                    </span>
                  </label>
                </li>
              {/each}
            </ul>
          </fieldset>
        {/if}

        {#if done.course || done.task}
          <div class="field">
            <h2 id="next-h">Next time, start with</h2>
            <p class="hint" id="next-hint">
              Add a to-do{done.task ? ` to ${done.task.title}` : ""}. Leaving a clear thread makes the next start easier.
            </p>
            <input type="text" bind:value={nextTodo} maxlength="200" aria-labelledby="next-h" aria-describedby="next-hint" placeholder="Redo problem 3.7 d" />
            {#if done.task}
              <label class="check">
                <input type="checkbox" bind:checked={taskDone} />
                The whole task ({done.task.title}) is done
              </label>
            {/if}
          </div>
        {/if}

        {#if error}
          <p class="error" role="alert">{error}</p>
        {/if}

        <div class="actions">
          {#if done.crateEarned}
            <button type="button" class="primary" disabled={saving} onclick={() => save(true)}>Save and open crate</button>
            <button type="submit" class="secondary" disabled={saving}>Save and continue</button>
          {:else}
            <button type="submit" class="primary" disabled={saving}>Save and continue</button>
          {/if}
          <button type="button" class="secondary" onclick={() => study.session.dismissCompletion()}>Skip notes</button>
          {#if study.session.breakPending}
            <span class="break">
              {study.session.breakPending.long ? "Long break" : "Break"}: {study.session.breakPending.minutes} min, starts when you are done
            </span>
          {:else if study.session.breakTimer}
            <span class="break" aria-live="off">
              {study.session.breakTimer.long ? "Long break" : "Break"}: {formatDuration(study.session.remaining)} left
              <button type="button" class="link" onclick={() => study.session.skipBreak()}>Skip break</button>
            </span>
          {/if}
        </div>
      </form>
    </div>
  </main>
{/if}

<style>
  .complete {
    min-height: 100vh;
    box-sizing: border-box;
    padding: 36px 24px 48px;
    background: var(--hs-ground);
  }

  .column {
    max-width: 720px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 20px;
  }

  .buddy {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 150px;
    height: 150px;
    border-radius: 20px;
  }

  h1 {
    margin: 0;
    font-family: var(--hs-font-display);
    font-weight: 600;
    font-size: 2.2rem;
  }

  .lead {
    margin: 6px 0 0;
    font-size: 1.05rem;
    color: var(--hs-ink-muted);
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding: 22px;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-lg);
    background: var(--hs-surface);
  }

  .earned {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .earned li {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-weight: 700;
  }

  .earned strong {
    color: var(--hs-success-strong);
  }

  .earned .muted strong {
    color: var(--hs-ink-subtle);
  }

  .level-row {
    display: flex;
    justify-content: space-between;
    font-weight: 800;
    font-size: 14px;
  }

  .bar {
    height: 10px;
    margin-top: 6px;
    border-radius: 999px;
    background: var(--hs-line);
    overflow: hidden;
  }

  .bar-fill {
    height: 100%;
    background: var(--hs-accent);
  }

  .crate {
    margin: 0;
    color: var(--hs-ink-muted);
  }

  .todo-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }

  h2 {
    margin: 0;
    font-family: var(--hs-font-display);
    font-weight: 600;
    font-size: 1.25rem;
  }

  legend {
    padding: 0;
    margin-bottom: 8px;
  }

  .hint {
    margin: 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--hs-ink-muted);
  }

  input[type="text"] {
    box-sizing: border-box;
    width: 100%;
    padding: 12px 14px;
    border: 1px solid var(--hs-field-line);
    border-radius: 12px;
    font: inherit;
    color: var(--hs-ink);
    background: var(--hs-surface);
  }

  .ratings {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(104px, 1fr));
    gap: 8px;
  }

  .rating {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    min-height: 64px;
    padding: 8px;
    border: 2px solid var(--hs-line);
    border-radius: 12px;
    background: var(--hs-surface);
    font: inherit;
    cursor: pointer;
  }

  .rating[aria-pressed="true"] {
    border-color: var(--hs-accent);
    background: var(--hs-accent-soft);
  }

  .rating-n {
    font-family: var(--hs-font-display);
    font-weight: 600;
    font-size: 1.3rem;
  }

  .rating-label {
    font-size: 13px;
    font-weight: 700;
    color: var(--hs-ink-muted);
  }

  .check {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 32px;
    font-weight: 700;
  }

  .todo-task {
    display: block;
    font-size: 12px;
    font-weight: 700;
    color: var(--hs-ink-muted);
  }

  .check input {
    width: 18px;
    height: 18px;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .actions button {
    min-height: 46px;
    padding: 0 20px;
    border-radius: 12px;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
  }

  .primary {
    border: 0;
    background: var(--hs-accent);
    color: var(--hs-on-accent);
  }

  .secondary {
    border: 1px solid var(--hs-line);
    background: var(--hs-surface);
    color: var(--hs-ink);
  }

  .break {
    margin-left: auto;
    font-weight: 800;
    color: var(--hs-accent-strong);
    font-variant-numeric: tabular-nums;
  }

  .actions .link {
    min-height: 32px;
    padding: 0 0 0 6px;
    border: 0;
    background: none;
    color: var(--hs-accent-strong);
    text-decoration: underline;
    font-weight: 700;
  }

  .error {
    margin: 0;
    color: var(--hs-danger);
    font-weight: 700;
  }

  /* Hover and press feedback. */
  button:not(:disabled):active {
    transform: translateY(1px);
  }

  .primary:not(:disabled):hover {
    background: var(--hs-accent-strong);
  }

  .secondary:not(:disabled):hover {
    background: var(--hs-ground);
  }

  .actions .link:not(:disabled):hover {
    text-decoration-thickness: 2px;
  }

  button:focus-visible,
  input:focus-visible {
    outline: 3px solid var(--hs-accent);
    outline-offset: 2px;
  }

  .question h2 small {
    font-family: var(--hs-font-body);
    font-size: 13px;
    font-weight: 600;
    color: var(--hs-ink-muted);
  }

  .question label {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .ideas {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    font-weight: 800;
    color: var(--hs-ink-muted);
  }

  .idea {
    min-height: 34px;
    padding: 0 12px;
    border: 1px solid var(--hs-field-line);
    border-radius: 999px;
    background: var(--hs-surface);
    color: var(--hs-ink);
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
  }

  .modes {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 8px;
  }

  .mode {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 12px;
    border: 1px solid var(--hs-field-line);
    border-radius: 12px;
    background: var(--hs-surface);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .mode[aria-checked="true"] {
    border: 1.5px solid var(--hs-accent);
    background: var(--hs-accent-soft);
  }

  .mode span {
    font-size: 12.5px;
    color: var(--hs-ink-muted);
  }

  .mode-now {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .chip {
    padding: 5px 12px;
    border-radius: 999px;
    background: var(--hs-accent-soft);
    color: var(--hs-accent-strong);
    font-weight: 800;
    font-size: 14px;
  }

  .mode-now .link {
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    font-size: 14px;
    font-weight: 800;
    color: var(--hs-accent-strong);
    cursor: pointer;
  }
</style>
