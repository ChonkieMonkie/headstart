// Headstart, a study companion that helps you get started, stay focused and keep going.
// Copyright (C) 2026  ChonkieMonkie
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

// Planned sessions, to-dos and parked thoughts, as the screens show and
// change them.

import {
  assignTodo,
  byOrder,
  type Course,
  clearThought,
  completeTodo,
  createTodo,
  deleteTodo,
  localDayKey,
  type MovedSlot,
  movedSlots,
  moveTodo,
  openTasks,
  openTodos,
  type Plan,
  type PlanView,
  parkThought,
  plansOn,
  reopenTodo,
  START_EARLY_MINUTES,
  type Task,
  type Thought,
  type Todo,
  type TodoTarget,
  todosForPlan,
  upcomingPlan,
  updateTodo,
} from "@headstart/core";
import type { Study } from "../study.svelte.ts";
import { copy } from "./copy.ts";

const MINUTE = 60_000;

export class Planning {
  constructor(private readonly study: Study) {}

  get openTasks(): Task[] {
    const state = this.study.state;
    return state ? openTasks(state) : [];
  }

  plansOn(day: string): PlanView[] {
    const state = this.study.state;
    return state ? plansOn(state, day, this.study.now) : [];
  }

  /** The day's plan slots whose session happened at another time: drawn as a faint outline. */
  movedSlots(day: string): MovedSlot[] {
    const state = this.study.state;
    return state ? movedSlots(state, day, this.study.now) : [];
  }

  get todayPlans(): PlanView[] {
    return this.plansOn(localDayKey(this.study.now));
  }

  /** The next plan that can still be started, today or later. */
  get upNext(): Plan | null {
    const state = this.study.state;
    return state ? upcomingPlan(state, this.study.now) : null;
  }

  /** The next plan can be carried out now: its slot starts within 30 minutes. */
  get upNextStartable(): boolean {
    const next = this.upNext;
    return next !== null && next.startAt - this.study.now <= START_EARLY_MINUTES * MINUTE;
  }

  /** Open to-dos of a course, or of one task (null: those not under a task). */
  todosOf(courseId: string, taskId?: string | null): Todo[] {
    const state = this.study.state;
    return state ? openTodos(state, courseId, taskId).map(copy) : [];
  }

  /** Every to-do of a course, open and done, in list order. */
  allTodosOf(courseId: string): Todo[] {
    const state = this.study.state;
    return state
      ? [...state.todos.values()]
          .filter((t) => t.courseId === courseId)
          .sort(byOrder)
          .map(copy)
      : [];
  }

  /**
   * Moves a to-do between two neighbours of the list it is shown in, and
   * (with `taskId`) to another task of its course.
   */
  async moveTodo(
    todoId: string,
    place: { after: string | null; before: string | null; taskId?: string | null },
  ): Promise<string | null> {
    const result = await this.study.run((s) => moveTodo(s, todoId, place));
    return result.ok || result.reason === "Nothing changed" ? null : result.reason;
  }

  /** Planned sessions that have not started, soonest first. */
  get openPlans(): Plan[] {
    const state = this.study.state;
    if (!state) return [];
    return [...state.plans.values()]
      .filter(
        (p) =>
          !p.cancelled && p.sessionId === null && p.startAt + p.minutes * MINUTE > this.study.now,
      )
      .sort((a, b) => a.startAt - b.startAt);
  }

  todosForPlan(planId: string): Todo[] {
    const state = this.study.state;
    return state ? todosForPlan(state, planId).map(copy) : [];
  }

  async addTodo(input: {
    courseId: string;
    taskId?: string | null;
    text: string;
    target?: TodoTarget;
  }): Promise<string | null> {
    const result = await this.study.run((s) =>
      createTodo(s, {
        todoId: this.study.newId(),
        courseId: input.courseId,
        ...(input.taskId ? { taskId: input.taskId } : {}),
        text: input.text,
        target: input.target ?? null,
      }),
    );
    return result.ok ? null : result.reason;
  }

  /** Parked thoughts that wait to be dealt with, oldest first. */
  get thoughts(): Thought[] {
    this.study.version;
    return this.study.engine ? [...this.study.engine.state.thoughts.values()].map(copy) : [];
  }

  /** Parks a thought, tied to the running session if there is one. */
  async parkThought(text: string): Promise<string | null> {
    const sessionId = this.study.engine?.state.active?.sessionId;
    const result = await this.study.run((s) =>
      parkThought(s, { thoughtId: this.study.newId(), text, ...(sessionId ? { sessionId } : {}) }),
    );
    return result.ok ? null : result.reason;
  }

  async clearThought(thoughtId: string): Promise<void> {
    await this.study.run((s) => clearThought(s, thoughtId));
  }

  /** The course (and task) of the session a thought was parked in, if it still fits. */
  thoughtHome(thought: Thought): { course: Course; taskId: string | null } | null {
    const state = this.study.engine?.state;
    if (!state || !thought.sessionId) return null;
    const from =
      state.sessions.get(thought.sessionId) ??
      (state.active?.sessionId === thought.sessionId ? state.active : null);
    const course = from?.courseId ? state.courses.get(from.courseId) : undefined;
    if (!course || course.archived) return null;
    const task = from?.taskId ? state.tasks.get(from.taskId) : undefined;
    return { course: copy(course), taskId: task && !task.done ? task.id : null };
  }

  /** Turns a thought into a to-do under a course (and task), and clears it. */
  async thoughtToTodo(
    thoughtId: string,
    target: { courseId: string; taskId: string | null },
  ): Promise<string | null> {
    const thought = this.study.engine?.state.thoughts.get(thoughtId);
    if (!thought) return null;
    const todoId = this.study.newId();
    const made = await this.study.run((s) =>
      createTodo(s, {
        todoId,
        courseId: target.courseId,
        ...(target.taskId ? { taskId: target.taskId } : {}),
        text: thought.text,
      }),
    );
    if (!made.ok) return made.reason;
    await this.study.run((s) => clearThought(s, thoughtId, todoId));
    return null;
  }

  async editTodo(todoId: string, text: string): Promise<string | null> {
    const result = await this.study.run((s) => updateTodo(s, todoId, text));
    return result.ok || result.reason === "Nothing changed" ? null : result.reason;
  }

  /** Ticks a to-do off or on. In a running session it counts for that session. */
  async toggleTodo(todo: Todo): Promise<void> {
    if (todo.done) await this.study.run((s) => reopenTodo(s, todo.id));
    else
      await this.study.run((s) => completeTodo(s, todo.id, this.study.session.active?.sessionId));
  }

  async removeTodo(todoId: string): Promise<void> {
    await this.study.run((s) => deleteTodo(s, todoId));
  }

  async assignTodo(todoId: string, target: TodoTarget): Promise<string | null> {
    const result = await this.study.run((s) => assignTodo(s, todoId, target));
    return result.ok ? null : result.reason;
  }
}
