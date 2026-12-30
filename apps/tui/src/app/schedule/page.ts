/** Scheduled tasks: prompts that T3 sends by itself, the next one first. */
import type { ScheduledTask } from "../../client/areas/schedule/types.ts";
import type { Host } from "../../client/types.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { icon } from "../../ui/icons.ts";
import type { Span } from "../../ui/types.ts";
import { age, count, moment } from "../format.ts";
import { createMachineList } from "../machine-list.ts";
import { withMachine } from "../projects/add.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { openTask } from "./form.ts";
import { tasksOf } from "./known.ts";

export interface Task {
  readonly host: Host;
  readonly task: ScheduledTask;
}
export interface TasksPage extends Page {
  readonly task: () => Task | null;
  readonly create: () => void;
}

const NEW = "new";

const SYMBOL: Readonly<Record<ScheduledTask["state"], Span>> = {
  never: icon("woke"),
  queued: icon("waiting"),
  running: icon("working"),
  succeeded: icon("woke"),
  failed: icon("failed"),
};

/** The one thread all its runs share, once there is one. */
export const threadOf = ({ thread }: ScheduledTask) => ("ref" in thread ? thread.ref : null);

export function createTasksPage(app: App): TasksPage {
  const keyOf = ({ host, task }: Task) => `${host.environmentId}:${task.id}`;
  const rowOf = (each: Task): Item => {
    const { task } = each;
    const { paused, blocked, nextRunAt, state } = task;
    const works = state === "running" || state === "queued";
    const next =
      nextRunAt === null
        ? task.schedule.type === "webhook"
          ? "when called"
          : ""
        : moment(nextRunAt, app.clock.now());
    return {
      kind: "row",
      key: keyOf(each),
      icon: blocked !== null ? icon("failed") : paused && !works ? null : SYMBOL[state],
      title: task.title,
      tone: paused ? "quiet" : blocked !== null || state === "failed" ? "loud" : "normal",
      columns: [quiet(task.when), paused ? quiet("paused") : { text: next }],
    };
  };
  const list = createMachineList(app, {
    entries: (host) => {
      const { loading, problem, tasks } = tasksOf(app, host.environmentId).get();
      return {
        words: problem ?? (loading ? "asking" : null),
        items: tasks.map((task) => rowOf({ host, task })),
      };
    },
    last: { kind: "row", key: NEW, icon: null, title: "New task", tone: "quiet", columns: [] },
    enter: () => enter(),
  });
  const all = (): ReadonlyArray<Task> =>
    list.hosts().flatMap((host) =>
      tasksOf(app, host.environmentId)
        .get()
        .tasks.map((task) => ({ host, task })),
    );
  const task = () => all().find((each) => keyOf(each) === list.mark()) ?? null;
  const create = () =>
    withMachine(app, "A new task on which machine?", (host) =>
      openTask(app, host, null, (id) => list.show(`${host.environmentId}:${id}`)),
    );
  const enter = () => {
    const now = task();
    if (now) openTask(app, now.host, now.task.id);
    else if (list.mark() === NEW) create();
  };

  return {
    key: "tasks",
    task,
    create,
    title: () => ({ text: "Scheduled tasks", ...list.where() }),
    places: () => ["tasks", "read"],
    marked: () => (task() ? ["task"] : []),
    hints: (): ReadonlyArray<HintEntry> => [
      "page.step",
      { id: "page.enter", label: task() ? "change" : "write one" },
      ...(task() ? ["task.run", "app.menu"] : []),
      "page.back",
    ],
    status: () => {
      const tasks = all();
      const failed = tasks.filter(({ task: { state } }) => state === "failed").length;
      return {
        left: failed > 0 ? [quiet(`${failed} failed`)] : [],
        right: tasks.length > 0 ? [quiet(count(tasks.length, "task"))] : [],
      };
    },
    body: list.body,
    moves: {
      ...list.moves,
      copy: () => {
        const now = task();
        if (now) app.copy(now.task.prompt, "Prompt");
      },
    },
    foot: () => {
      const now = task();
      if (!now)
        return list.mark() === NEW
          ? [
              quiet(
                "A prompt that T3 Code sends at a time, again and again, or when an address is called",
              ),
            ]
          : [];
      const { blocked, state, problem, lastRunAt, runs, projectTitle } = now.task;
      const since = lastRunAt === null ? "now" : age(lastRunAt, app.clock.now());
      const ago = since === "now" ? "just now" : `${since} ago`;
      const about = quiet(`   ${count(runs, "run")}, ${projectTitle}`);
      if (blocked !== null) return [inked(blocked, "failed")];
      switch (state) {
        case "never":
          return [{ text: "Has not run yet" }, quiet(`   ${projectTitle}`)];
        case "queued":
          return [{ text: "Its prompt waits in the thread" }, about];
        case "running":
          return [{ text: `Began ${ago} and still works` }, about];
        case "failed":
          return [inked(`Failed ${ago}. ${problem ?? ""}`.trim(), "failed"), about];
        case "succeeded":
          return [{ text: `Ran ${ago}` }, about];
      }
    },
  };
}
