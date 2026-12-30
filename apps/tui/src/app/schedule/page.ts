/** Scheduled tasks: prompts that T3 sends by itself, the next one first. */
import type { ScheduledTask } from "../../client/areas/schedule/types.ts";
import type { Host } from "../../client/types.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { icon } from "../../ui/icons.ts";
import type { Span } from "../../ui/types.ts";
import { age, count, moment } from "../format.ts";
import { createMachineList } from "../machine-list.ts";
import { copyKey, createPeek } from "../masked.ts";
import { startingProject } from "../new-thread/project.ts";
import { withMachine } from "../projects/add.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { openTask } from "./form.ts";
import { tasksOf } from "./known.ts";
import { type Zone, zoneOf } from "../zone.ts";
import { whenOf } from "./words.ts";

export interface Task {
  readonly host: Host;
  readonly task: ScheduledTask;
}
export interface TasksPage extends Page {
  readonly task: () => Task | null;
  readonly create: () => void;
  /** The address of a webhook task, for a moment. */
  readonly peek: () => void;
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

/** `folder`: where the program was started. */
export function createTasksPage(app: App, folder: string | null): TasksPage {
  // The page itself hides which thread was open.
  const start = startingProject(app, folder, null)?.project ?? null;
  const peek = createPeek(app);
  const keyOf = ({ host, task }: Task) => `${host.environmentId}:${task.id}`;
  const rowOf = (each: Task, zone: Zone): Item => {
    const { task } = each;
    const { paused, blocked, nextRunAt, state } = task;
    const works = state === "running" || state === "queued";
    const next =
      nextRunAt === null
        ? task.schedule.type === "webhook"
          ? "when called"
          : ""
        : moment(nextRunAt, app.clock.now(), zone);
    return {
      kind: "row",
      key: keyOf(each),
      icon: blocked !== null ? icon("failed") : paused && !works ? null : SYMBOL[state],
      title: task.title,
      tone: paused ? "quiet" : blocked !== null || state === "failed" ? "loud" : "normal",
      columns: [quiet(whenOf(task, zone)), paused ? quiet("paused") : { text: next }],
    };
  };
  const list = createMachineList(app, {
    id: "tasks",
    entries: (host) => {
      const { loading, problem, tasks, timeZone } = tasksOf(app, host.environmentId).get();
      const zone = zoneOf(timeZone, app.clock.now());
      const clock = zone.other === null ? null : `times are those of ${zone.other}`;
      return {
        loading,
        words: problem ?? (loading ? "asking" : tasks.length > 0 ? clock : null),
        items: tasks.map((task) => rowOf({ host, task }, zone)),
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
      openTask(app, host, { start }, (id) => list.show(`${host.environmentId}:${id}`)),
    );
  const enter = () => {
    const now = task();
    if (now) openTask(app, now.host, { id: now.task.id });
    else if (list.mark() === NEW) create();
  };

  return {
    key: "tasks",
    task,
    create,
    peek: peek.show,
    title: () => ({ text: "Scheduled tasks", ...list.where() }),
    places: () => ["tasks", "read"],
    marked: () => (task() ? ["task"] : []),
    hints: (): ReadonlyArray<HintEntry> => [
      "page.step",
      { id: "page.enter", label: task() ? "change" : "write one" },
      ...(task() ? ["app.menu"] : []),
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
        if (now?.task.webhook) copyKey(app, now.task.webhook.address);
        else if (now) app.copy(now.task.prompt, "Prompt");
      },
    },
    foot: (width) => {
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
      // In a narrow list the schedule has no column.
      const { timeZone } = tasksOf(app, now.host.environmentId).get();
      const when = width < 72 ? `${whenOf(now.task, zoneOf(timeZone, app.clock.now()))}   ` : "";
      const since = lastRunAt === null ? "now" : age(lastRunAt, app.clock.now());
      const ago = since === "now" ? "just now" : `${since} ago`;
      const about = quiet(`   ${count(runs, "run")}, ${projectTitle}`);
      if (blocked !== null) return [inked(blocked, "failed")];
      const { webhook } = now.task;
      if (webhook && state !== "failed" && state !== "running")
        return [
          { text: peek.of(webhook.address) },
          quiet(`   l shows it   ${lastRunAt === null ? "never called" : `ran ${ago}`}`),
        ];
      switch (state) {
        case "never":
          return [quiet(when), { text: "Has not run yet" }, quiet(`   ${projectTitle}`)];
        case "queued":
          return [quiet(when), { text: "Its prompt waits in the thread" }, about];
        case "running":
          return [quiet(when), { text: `Began ${ago} and still works` }, about];
        case "failed":
          return [inked(`Failed ${ago}. ${problem ?? ""}`.trim(), "failed"), about];
        case "succeeded":
          return [quiet(when), { text: `Ran ${ago}` }, about];
      }
    },
  };
}
