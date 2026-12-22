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

<!-- The running session: a big countdown and the few controls a focused person needs. Used in the normal window and in full screen. -->
<script lang="ts">
  import MathText from "./MathText.svelte";
  import { formatDuration, WORK_MODES, type WorkMode } from "@headstart/core";
  import { MODE_LABELS } from "#lib/modes.ts";
  import { taskGroups } from "#lib/options.ts";
  import { Mascot } from "@headstart/ui";
  import type { Study } from "#lib/study.svelte.ts";
  import CourseName from "./CourseName.svelte";
  import { dragRow, type Drop, KeyboardMove } from "#lib/reorder.svelte.ts";
  import DragHandle from "./DragHandle.svelte";
  import Select from "./Select.svelte";
  import HoldButton from "./HoldButton.svelte";
  import ParkField from "./ParkField.svelte";

  let { study }: { study: Study } = $props();

  let confirmingEnd = $state(false);

  // Do Not Disturb: a small chip says so for 4 s when it turns on (or fails),
  // then only a quiet moon button stays beside the layout buttons.
  const dndFailed = $derived(!study.session.dndActive && study.session.dndError !== null);
  const dndShown = $derived(study.session.dndActive || dndFailed);
  let dndChip = $state(false);
  let dndInfo = $state(false);
  let dndWas = false;
  $effect(() => {
    const on = dndShown;
    if (on && !dndWas) {
      dndChip = true;
      const timer = setTimeout(() => (dndChip = false), 4000);
      dndWas = on;
      return () => clearTimeout(timer);
    }
    dndWas = on;
    if (!on) dndChip = false;
  });
  const dndText = $derived(
    dndFailed
      ? "Do Not Disturb did not turn on. Check Focus tools in Settings after this session."
      : "Do Not Disturb is on until this session ends. You can change it in Focus tools in Settings.",
  );
  const course = $derived(study.course(study.session.active?.courseId ?? null));
  const task = $derived(study.task(study.session.active?.taskId ?? null));
  const sessionsToday = $derived(study.stats(1)?.todaySessions ?? 0);
  const todos = $derived(study.session.sessionTodos);
  const fromList = $derived(
    course ? study.planning.todosOf(course.id).filter((t) => !todos.some((own) => own.id === t.id)) : [],
  );
  /** The task's next to-do when the session has none: shown with a checkbox, never as plain text. */
  const nextTodo = $derived(task ? (fromList.find((t) => t.taskId === task.id && !t.done) ?? null) : null);
  async function tickNext(): Promise<void> {
    const sessionId = study.session.active?.sessionId;
    if (!nextTodo || !sessionId) return;
    todoError = await study.planning.assignTodo(nextTodo.id, { sessionId });
    if (!todoError) await study.planning.toggleTodo({ ...nextTodo, sessionId });
  }
  // The task a to-do belongs to, only when it is not the session's own task (that is the heading).
  const taskOf = (taskId: string | null) =>
    taskId && taskId !== task?.id ? (study.task(taskId)?.title ?? null) : null;

  // Dragging sets the order the session's to-dos are done in.
  async function drop({ id, after, before }: Drop): Promise<void> {
    todoError = await study.planning.moveTodo(id, { after, before });
  }
  const keys = new KeyboardMove(drop, (id) => todos.find((t) => t.id === id)?.text ?? "To-do");
  // Changing what the session is for: "task:<id>", "course:<id>" or "".
  let changing = $state(false);
  let changeError = $state<string | null>(null);
  const target = $derived(task ? `task:${task.id}` : course ? `course:${course.id}` : "");
  const mode = $derived(study.session.active?.mode ?? null);
  const modeGroups = [
    { label: "", options: [{ value: "", label: "No mode" }, ...WORK_MODES.map((m) => ({ value: m, label: MODE_LABELS[m].name, hint: MODE_LABELS[m].hint }))] },
  ];
  async function changeMode(value: string): Promise<void> {
    const id = study.session.active?.sessionId;
    if (id) await study.session.setMode(id, (value || null) as WorkMode | null);
  }

  // A click anywhere outside the popover closes it.
  let subLine = $state<HTMLElement | null>(null);
  $effect(() => {
    if (!changing) return;
    const away = (e: PointerEvent) => {
      if (subLine && !subLine.contains(e.target as Node)) changing = false;
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  });

  async function retarget(value: string): Promise<void> {
    const [kind, id = null] = value ? value.split(":") : [""];
    const taskId = kind === "task" ? id : null;
    const courseId = kind === "course" ? id : null;
    changeError = await study.session.retarget({ courseId, taskId });
    if (!changeError) changing = false;
  }
  let pickTodo = $state("");
  let newTodo = $state("");
  let todoError = $state<string | null>(null);

  async function addToSession(todoId: string): Promise<void> {
    const sessionId = study.session.active?.sessionId;
    if (!todoId || !sessionId) return;
    todoError = await study.planning.assignTodo(todoId, { sessionId });
    pickTodo = "";
  }

  async function addNew(): Promise<void> {
    const sessionId = study.session.active?.sessionId;
    if (!course || !sessionId || !newTodo.trim()) return;
    todoError = await study.planning.addTodo({ courseId: course.id, taskId: task?.id ?? null, text: newTodo, target: { sessionId } });
    if (!todoError) newTodo = "";
  }
  const RADIUS = 140;
  const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
  const minutesDone = $derived(
    study.session.active ? Math.floor((study.session.active.plannedMs + study.session.active.extendedMs - study.session.remaining) / 60_000) : 0,
  );

  function wantsSpace(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return (
      target.isContentEditable ||
      target.closest("button, input, textarea, select, [role='listbox'], [role='option'], [role='combobox']") !== null
    );
  }

  function onkeydown(event: KeyboardEvent): void {
    // Space pauses and resumes, unless a control has focus and wants it:
    // a button, a text field or an open list.
    if (event.key !== " " || wantsSpace(event.target)) return;
    event.preventDefault();
    study.session.togglePause();
  }
</script>

<svelte:window {onkeydown} />

<section class="focus" aria-label="Focus session">
  <header>
    <div>
      <p class="eyebrow">
        {#if course}<CourseName {course} />{:else}Focus session{/if}
      </p>
      <div class="sub-line" bind:this={subLine}>
        <p class="sub">
          {task ? `${task.title} · ` : ""}Session {sessionsToday + 1} today ·{#if mode}{` ${MODE_LABELS[mode].name} ·`}{/if}
          <button type="button" class="inline" aria-expanded={changing} onclick={() => (changing = !changing)}>Change</button>
        </p>
        {#if changing}
          <!-- Floats over the page, so nothing below moves while it is open. -->
          <div
            class="change"
            role="dialog"
            aria-label="Change what this session is for"
            tabindex="-1"
            onkeydown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                changing = false;
              }
            }}
            onfocusout={(e) => {
              const next = e.relatedTarget as Node | null;
              if (next && !e.currentTarget.contains(next) && !(next as Element).closest?.("[role='listbox']")) changing = false;
            }}
          >
            <Select
              dark
              value={target}
              label="What this session is for"
              groups={taskGroups(study, { none: "No course", courses: true })}
              onchange={(value) => retarget(value)}
            />
            <p class="hint">The whole session moves, so its time counts for the new choice.</p>
            <Select dark value={mode ?? ""} label="How you are working" groups={modeGroups} onchange={(value) => changeMode(value)} />
            {#if changeError}<p class="todo-error" role="alert">{changeError}</p>{/if}
            <button type="button" class="link" onclick={() => (changing = false)}>Cancel</button>
          </div>
        {/if}
      </div>
    </div>
    <div class="layout">
      {#if dndShown}
        <span class="dnd-wrap">
          <button
            type="button"
            class="ghost moon"
            class:failed={dndFailed}
            aria-label={dndText}
            title={dndText}
            aria-expanded={dndInfo}
            onclick={() => (dndInfo = !dndInfo)}
          >
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M9.6 1.6a6.6 6.6 0 1 0 4.9 10.3A6 6 0 0 1 9.6 1.6z" /></svg>
          </button>
          {#if dndInfo}
            <span class="dnd-info" role="status">{dndText}</span>
          {/if}
        </span>
      {/if}
      {#if study.session.layout === "full"}
        <HoldButton label="Exit full screen" onhold={() => study.session.setLayout("normal")} />
      {:else}
        <button type="button" class="ghost" onclick={() => study.session.setLayout("full")}>Full screen</button>
        <button type="button" class="ghost" onclick={() => study.session.setLayout("compact")}>Compact timer</button>
      {/if}
    </div>
  </header>

  <div class="center">
    <div class="stage">
    {#if study.buddy.look}
      <div class="buddy">
        <Mascot look={study.buddy.look} mood={study.buddy.mood} size={200} />
      </div>
    {/if}
    <div class="ring">
      <svg viewBox="0 0 320 320" aria-hidden="true">
        <circle cx="160" cy="160" r={RADIUS} class="track" />
        <circle
          cx="160"
          cy="160"
          r={RADIUS}
          class="done"
          stroke-dasharray={CIRCUMFERENCE}
          stroke-dashoffset={CIRCUMFERENCE * (1 - study.session.progress)}
        />
      </svg>
      <div class="readout">
        <span class="clock" role="timer" aria-live="off">{formatDuration(study.session.remaining)}</span>
        <span class="label">{study.session.paused ? "Paused" : "until your break"}</span>
      </div>
    </div>
    </div>
    <p class="dnd-chip" class:shown={dndChip} class:failed={dndFailed} role="status" aria-hidden={!dndChip}>
      <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M9.6 1.6a6.6 6.6 0 1 0 4.9 10.3A6 6 0 0 1 9.6 1.6z" /></svg>
      {dndFailed ? "Do Not Disturb did not turn on · Check Settings" : "Do Not Disturb is on"}
    </p>

    {#if todos.length > 0 || course}
      <section class="next-step" aria-label="To-dos for this session">
        <span>{todos.length > 0 ? "This session" : "Next step"}</span>
        {#if todos.length > 0}
          <ul class="todos" data-reorder="session">
            {#each todos as todo (todo.id)}
              <li class="todo-row" data-reorder-id={todo.id}>
                <DragHandle
                  dark
                  label={todo.text}
                  held={keys.held?.id === todo.id}
                  onpointerdown={(e) => dragRow(e, drop)}
                  onkeydown={(e) => {
                    if (keys.key(e, todos.map((t) => t.id), todo.id)) e.preventDefault();
                  }}
                />
                <label class:done={todo.done}>
                  <input type="checkbox" checked={todo.done} onchange={() => study.planning.toggleTodo(todo)} />
                  <span>
                    <span class="todo-text"><MathText text={todo.text} /></span>
                    {#if taskOf(todo.taskId)}<small class="todo-task">{taskOf(todo.taskId)}</small>{/if}
                  </span>
                </label>
              </li>
            {/each}
          </ul>
          <p class="reorder-live" aria-live="polite">{keys.message}</p>
        {:else if nextTodo}
          <ul class="todos">
            <li class="todo-row">
              <label>
                <input type="checkbox" checked={false} onchange={tickNext} />
                <span><span class="todo-text"><MathText text={nextTodo.text} /></span></span>
              </label>
            </li>
          </ul>
        {:else if task?.nextStep}
          <p class="plain"><MathText text={task.nextStep} /></p>
        {/if}
        {#if course}
          <div class="add">
            {#if fromList.length > 0}
              <Select
                dark
                bind:value={pickTodo}
                label="Add a to-do from your list"
                onchange={(id) => addToSession(id)}
                groups={[
                  { label: "", options: [{ value: "", label: "Add from your list…" }] },
                  { label: "", options: fromList.map((t) => ({ value: t.id, label: t.text, hint: t.taskId ? (study.task(t.taskId)?.title ?? "") : "" })) },
                ]}
              />
            {/if}
            <form
              onsubmit={(e) => {
                e.preventDefault();
                addNew();
              }}
            >
              <input type="text" bind:value={newTodo} maxlength="200" placeholder="Add a to-do" aria-label="New to-do for this session" />
            </form>
          </div>
          {#if todoError}<p class="todo-error" role="alert">{todoError}</p>{/if}
        {/if}
      </section>
    {/if}

    <ParkField {study} />

    {#if confirmingEnd}
      <div class="confirm" role="group" aria-label="End the session">
        <p>
          {#if minutesDone < 1}
            End now? Under a minute is not saved.
          {:else}
            End now? You keep the {minutesDone} {minutesDone === 1 ? "minute" : "minutes"} you studied.
          {/if}
        </p>
        <div class="controls">
          <button type="button" class="primary" onclick={() => (confirmingEnd = false)}>Keep going</button>
          <button
            type="button"
            class="ghost"
            onclick={() => {
              confirmingEnd = false;
              study.session.end();
            }}>End session</button
          >
        </div>
      </div>
    {:else}
      <div class="controls">
        <button type="button" class="primary" onclick={() => study.session.togglePause()}>
          {study.session.paused ? "Resume" : "Pause"}
        </button>
        <button type="button" class="ghost" onclick={() => study.session.extend(5)}>+5 min</button>
        <button type="button" class="ghost" onclick={() => (confirmingEnd = true)}>End session</button>
      </div>
      <button type="button" class="link" onclick={() => study.session.logDistraction()}>
        Got distracted{study.session.distractions > 0 ? ` (${study.session.distractions})` : ""}
      </button>
    {/if}
  </div>
</section>

<style>
  .focus {
    min-height: 100vh;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    padding: 24px 28px 40px;
    background: var(--hs-focus-ground);
    color: var(--hs-focus-text);
  }

  header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }

  .eyebrow {
    margin: 0;
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--hs-focus-accent);
  }


  .next-step {
    max-width: 520px;
    margin: 0;
    padding: 12px 18px;
    border-radius: 14px;
    background: var(--hs-focus-surface);
    text-align: center;
    line-height: 1.5;
  }

  .next-step {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: min(420px, 90vw);
    text-align: left;
  }

  .todos {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  /* Styled through the row's own class, so the drag ghost (a copy of the row placed in <body>) looks the same. */
  .todo-row label {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-height: 32px;
    font-weight: 700;
    cursor: pointer;
  }

  .todo-row {
    display: flex;
    align-items: flex-start;
    gap: 4px;
  }

  .todo-row label.done {
    color: var(--hs-focus-text-muted);
  }

  .todo-row label.done .todo-text {
    text-decoration: line-through;
  }

  .todo-row input {
    width: 18px;
    height: 18px;
    margin: 2px 0 0;
    flex: none;
    accent-color: var(--hs-focus-accent);
  }

  .plain {
    margin: 0;
  }

  .sub-line {
    position: relative;
  }

  .change {
    position: absolute;
    top: calc(100% + 8px);
    left: 0;
    z-index: 20;
    width: min(360px, calc(100vw - 56px));
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 14px;
    border-radius: 14px;
    background: var(--hs-focus-surface);
    box-shadow: 0 14px 32px rgb(0 0 0 / 0.35);
  }

  .change :global(.select) {
    width: 100%;
  }

  .hint {
    margin: 0;
    font-size: 13px;
    color: var(--hs-focus-text-muted);
  }

  .inline {
    min-height: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--hs-focus-text);
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .inline:hover {
    color: var(--hs-focus-accent);
  }

  .todo-task {
    display: block;
    font-size: 12px;
    font-weight: 700;
    color: var(--hs-focus-text-muted);
  }


  .add {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .add form {
    flex: 1 1 180px;
    display: flex;
  }

  .add input {
    flex: 1 1 auto;
    min-height: 44px;
    box-sizing: border-box;
    padding: 0 12px;
    border: 1px solid #3a4070;
    border-radius: 12px;
    background: transparent;
    font: inherit;
    font-weight: 600;
    color: var(--hs-focus-text);
  }

  .add input::placeholder {
    color: var(--hs-focus-text-muted);
  }

  .todo-error {
    margin: 0;
    color: #ffb4a8;
    font-weight: 700;
  }

  .next-step > span {
    display: block;
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--hs-focus-accent);
  }

  .sub {
    margin: 2px 0 0;
    font-weight: 700;
    color: var(--hs-focus-text-muted);
  }

  .layout {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .center {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 26px;
  }

  .stage {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 40px;
  }

  .buddy {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 220px;
    height: 220px;
    border-radius: 50%;
    background: #252a50;
  }

  .ring {
    position: relative;
    width: min(340px, 70vw);
    aspect-ratio: 1;
  }

  .ring svg {
    width: 100%;
    height: 100%;
    transform: rotate(-90deg);
  }

  circle {
    fill: none;
    stroke-width: 14;
  }

  .track {
    stroke: var(--hs-focus-surface);
  }

  .done {
    stroke: var(--hs-focus-accent);
    stroke-linecap: round;
    transition: stroke-dashoffset 1s linear;
  }

  .readout {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
  }

  .clock {
    font-family: var(--hs-font-display);
    font-weight: 600;
    font-size: clamp(3rem, 9vw, 4.6rem);
    font-variant-numeric: tabular-nums;
  }

  .label {
    font-weight: 700;
    color: var(--hs-focus-text-muted);
  }

  .dnd-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    margin: -10px 0 0;
    padding: 0 10px;
    border-radius: 999px;
    background: var(--hs-focus-surface);
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
    color: var(--hs-focus-text-muted);
    opacity: 0;
    transition: opacity 0.6s ease;
    pointer-events: none;
  }

  .dnd-chip.shown {
    opacity: 1;
  }

  .dnd-chip svg,
  .moon svg {
    fill: currentColor;
  }

  .dnd-chip.failed,
  .ghost.moon.failed {
    color: #ffc98a;
  }

  .dnd-wrap {
    position: relative;
    display: inline-flex;
  }

  .ghost.moon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    aspect-ratio: 1;
    color: var(--hs-focus-text-muted);
  }

  .dnd-info {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    z-index: 5;
    width: 240px;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--hs-focus-surface);
    font-size: 13px;
    line-height: 1.4;
    color: var(--hs-focus-text);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
  }

  @media (prefers-reduced-motion: reduce) {
    .dnd-chip {
      transition: none;
    }
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 10px;
  }

  .confirm {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    text-align: center;
  }

  .confirm p {
    margin: 0;
    font-weight: 700;
  }

  button {
    min-height: 48px;
    padding: 0 20px;
    border-radius: 14px;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
  }

  .primary {
    min-width: 132px;
    border: 0;
    background: var(--hs-focus-accent);
    color: var(--hs-focus-ground);
  }

  .ghost {
    border: 1px solid #3a4070;
    background: transparent;
    color: var(--hs-focus-text);
  }

  .link {
    min-height: 44px;
    border: 0;
    background: none;
    color: var(--hs-focus-text-muted);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  /* Hover and press feedback, a little lighter on the dark surface. */
  button:not(:disabled):active {
    transform: translateY(1px);
  }

  .primary:not(:disabled):hover {
    background: color-mix(in srgb, var(--hs-focus-accent) 82%, #fff);
  }

  .ghost:not(:disabled):hover {
    border-color: #5a6094;
    background: rgb(255 255 255 / 0.08);
  }

  .link:not(:disabled):hover {
    color: var(--hs-focus-text);
  }

  button:focus-visible {
    outline: 3px solid var(--hs-focus-accent);
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    .done {
      transition: none;
    }
  }
</style>
