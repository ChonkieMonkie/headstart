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

// What the native shell is told: the tray timer, the tray panel and the
// reminders, and the actions that come back from the tray.

import {
  breakAfter,
  planToStartNow,
  remainingMs,
  reminderRules,
  TIMER_PRESETS,
  todosForSession,
  unopenedCrates,
  upcomingPlan,
  upcomingReminders,
} from "@headstart/core";
import { clockTime } from "../format.ts";
import { nextLookahead } from "../lookahead.ts";
import { courseLabel } from "../options.ts";
import { type PanelSnapshot, setReminders, type TimerSnapshot, type TrayAction } from "../shell.ts";
import type { Study } from "../study.svelte.ts";

const MINUTE = 60_000;

export class ShellSync {
  constructor(private readonly study: Study) {}

  remindersAt = 0;

  onTrayAction(action: TrayAction): void {
    if (action.startsWith("park:")) {
      this.study.planning.parkThought(action.slice("park:".length));
      return;
    }
    if (action.startsWith("toggle-todo:")) {
      const todo = this.study.engine?.state.todos.get(action.slice("toggle-todo:".length));
      if (todo) this.study.planning.toggleTodo(todo);
      return;
    }
    switch (action) {
      case "start":
        this.study.session.startNext({ show: false });
        return;
      case "start-five":
        this.study.session.start({
          auto: true,
          minutes: TIMER_PRESETS.justFive.focusMinutes,
          show: false,
        });
        return;
      case "pause":
        this.study.session.pause();
        return;
      case "resume":
        this.study.session.resume();
        return;
      case "extend":
        this.study.session.extend();
        return;
      case "end":
        this.study.session.end();
        return;
      case "skip-break":
        this.study.session.skipBreak();
        return;
      case "done-today":
        this.study.session.doneForToday();
        return;
      case "full":
      case "compact":
        this.study.session.setLayout(action);
        return;
      case "open":
        // Opening the app from the tray means the big window, not the compact timer.
        if (
          this.study.session.layout === "compact" &&
          (this.study.session.active || this.study.session.breakTimer)
        )
          this.study.session.setLayout("normal");
        return;
      case "review":
        if (
          this.study.session.layout === "compact" &&
          (this.study.session.active || this.study.session.breakTimer)
        )
          this.study.session.setLayout("normal");
        this.study.reviews.openReviews();
        return;
    }
  }

  /** Hands the next day of reminders to the shell, which shows them on time. */
  syncReminders(): void {
    const state = this.study.engine?.state;
    if (!state) return;
    this.remindersAt = Date.now();
    const reminders = upcomingReminders(state, Date.now(), reminderRules(state.settings)).map(
      (reminder) => {
        const course = this.study.course(reminder.plan.courseId);
        const task = this.study.task(reminder.plan.taskId);
        const what = task?.title ?? course?.name ?? "your session";
        if (reminder.kind === "soon") {
          return {
            id: reminder.id,
            at: this.study.devtools.toShell(reminder.at),
            title: `Starting at ${clockTime(reminder.plan.startAt)}`,
            body: reminder.plan.ifThen
              ? reminder.plan.ifThen
              : task?.nextStep
                ? `${course ? courseLabel(course) : task.title}: ${task.nextStep}`
                : `Time for ${what}.`,
          };
        }
        return {
          id: reminder.id,
          at: this.study.devtools.toShell(reminder.at),
          title: `Still up for ${what}?`,
          body: "How about just 5 minutes? You can stop after that.",
        };
      },
    );
    // The weekly look-ahead, when it is turned on and comes within a day.
    if (state.settings.weeklyLookahead) {
      const at = nextLookahead(state.settings, Date.now());
      if (at - Date.now() < 24 * 60 * MINUTE) {
        reminders.push({
          id: `lookahead:${at}`,
          at: this.study.devtools.toShell(at),
          title: "Your week look-ahead is ready",
          body: "Two minutes: last week, what is coming up, and the next two days.",
        });
      }
    }
    setReminders(reminders);
  }

  timerSnapshot(): TimerSnapshot | null {
    const now = Date.now();
    if (this.study.session.active) {
      const left = remainingMs(this.study.session.active, now);
      const minutes = Math.round(
        (this.study.session.active.plannedMs + this.study.session.active.extendedMs) / MINUTE,
      );
      return {
        kind: "focus",
        endsAt:
          this.study.session.active.pausedAt === null
            ? this.study.devtools.toShell(now + left)
            : null,
        remainingMs: left,
        totalMs: this.study.session.active.plannedMs + this.study.session.active.extendedMs,
        ...this.#focusDoneText(minutes),
        chime: this.study.settings.chime,
      };
    }
    if (this.study.session.breakTimer) {
      return {
        kind: "break",
        endsAt: this.study.devtools.toShell(this.study.session.breakTimer.endsAt),
        remainingMs: this.study.session.breakTimer.endsAt - now,
        totalMs: this.study.session.breakTimer.minutes * MINUTE,
        doneTitle: "Break is over",
        doneBody: this.study.settings.autoStartNext
          ? `Session ${this.study.session.sessionsToday() + 1} starts in 10 seconds.`
          : `Session ${this.study.session.sessionsToday() + 1} is ready when you are.`,
        chime: this.study.settings.chime,
      };
    }
    return null;
  }

  /** The notification when a session ends. The break starts once the notes are saved or skipped. */
  #focusDoneText(minutes: number): { doneTitle: string; doneBody: string } {
    if (!this.study.settings.autoBreak) {
      return {
        doneTitle: `${minutes} minutes done!`,
        doneBody: "Write down what you remember while it is fresh.",
      };
    }
    const active = this.study.session.active;
    const running = active ? [{ startedAt: active.startedAt, endedAt: Date.now() }] : [];
    const rest = breakAfter(this.study.session.sessionInBlock(running), this.study.session.preset);
    return {
      doneTitle: `${minutes} minutes done! ${rest.long ? "Long break" : "Break"}: ${rest.minutes} min`,
      doneBody: "Note what you remember. Your break starts when you are done.",
    };
  }

  panelSnapshot(): PanelSnapshot {
    const state = this.study.engine?.state;
    const now = Date.now();
    const stats = this.study.stats(1);
    const running = this.study.session.active;
    const runningTask = running ? this.study.task(running.taskId) : null;
    const runningCourse = running ? this.study.course(running.courseId) : null;
    const next = state && !running ? upcomingPlan(state, now) : null;
    const nextTask = next ? this.study.task(next.taskId) : null;
    const nextCourse = next ? this.study.course(next.courseId) : null;
    const startsNow =
      state && next
        ? planToStartNow(state, now, this.study.context.rewards)?.id === next.id
        : false;
    return {
      timer: this.timerSnapshot(),
      heading: running ? (runningTask?.title ?? runningCourse?.name ?? "Focus session") : null,
      course: runningCourse?.name ?? null,
      thoughts: state?.thoughts.size ?? 0,
      nextStep: (running ? runningTask : nextTask)?.nextStep ?? null,
      todos:
        state && running
          ? todosForSession(state, running.sessionId).map((t) => ({
              id: t.id,
              text: t.text,
              // The session's own task is the heading already.
              task:
                t.taskId && t.taskId !== running.taskId
                  ? (this.study.task(t.taskId)?.title ?? null)
                  : null,
              done: t.done,
            }))
          : [],
      upNext: next
        ? {
            time: clockTime(next.startAt),
            course: nextCourse ? courseLabel(nextCourse) : "Study session",
            task: nextTask?.title ?? null,
            startsNow,
          }
        : null,
      focusTodayMinutes: stats?.todayMinutes ?? 0,
      sessionsToday: stats?.todaySessions ?? 0,
      crateProgress: state?.crateProgress ?? 0,
      crateEvery: this.study.context.rewards.studyCrateEvery,
      cratesWaiting: state ? unopenedCrates(state).length : 0,
      reviewsDue: this.study.reviews.reviewsToday.length,
      focusMinutes: this.study.settings.focusMinutes,
      mascot:
        state?.mascot != null
          ? {
              species: state.mascot,
              equipped: { ...state.equipped[state.mascot] },
              mood: this.study.buddy.mood,
              line: this.study.buddy.mascotLine,
            }
          : null,
    };
  }
}
