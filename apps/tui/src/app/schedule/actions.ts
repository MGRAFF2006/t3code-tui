import { copyKey } from "../masked.ts";
import { OPEN_ALREADY } from "../open-already.ts";
import { mayNowhere, needing } from "../rights.ts";
import type { Action, App } from "../types.ts";
import { tasksOf } from "./known.ts";
import { createTasksPage, type Task, type TasksPage, threadOf } from "./page.ts";
import { newAddress, openDeliveries, setSignature } from "./webhook.ts";

const pageOf = (app: App): TasksPage | null => {
  const page = app.page();
  return page.places().includes("tasks") ? (page as TasksPage) : null;
};

const forTask = (
  id: string,
  name: string,
  when: (task: Task) => boolean | string,
  run: (app: App, task: Task) => void,
  more: Partial<Action> = {},
): Action => ({
  id: `task.${id}`,
  name,
  on: "task",
  where: ["tasks"],
  ...more,
  when: (app) => {
    const task = pageOf(app)?.task();
    return task ? when(task) : false;
  },
  run: (app) => {
    const task = pageOf(app)?.task();
    if (task) run(app, task);
  },
});
const setPaused =
  (paused: boolean) =>
  (app: App, { host, task }: Task) =>
    void app.act(() => tasksOf(app, host.environmentId).pause(task.id, paused), {
      say: `${task.title} ${paused ? "is paused" : "goes on"}.`,
    });
const isWebhook = ({ task }: Task) => task.webhook !== null;

const CHANGES = ["run", "pause", "resume", "requests", "signature", "new-address", "remove"];

export const scheduleActions = (folder: () => string | null): ReadonlyArray<Action> =>
  needing(
    Object.fromEntries(CHANGES.map((id) => [`task.${id}`, "orchestration:operate" as const])),
    [
      {
        id: "tasks.open",
        name: "Scheduled tasks",
        terms: ["cron", "automation", "repeat", "webhook", "timer"],
        when: (app) => pageOf(app) === null || OPEN_ALREADY,
        run: (app) => app.push(createTasksPage(app, folder())),
      },
      {
        id: "tasks.new",
        name: "New scheduled task",
        terms: ["cron", "automation", "repeat", "webhook"],
        when: (app) => mayNowhere(app, "orchestration:operate") ?? true,
        run: (app) => {
          const page = pageOf(app) ?? createTasksPage(app, folder());
          if (pageOf(app) === null) app.push(page);
          page.create();
        },
      },
      forTask(
        "run",
        "Run it now",
        ({ task }) =>
          task.blocked ??
          (task.schedule.type !== "webhook" ||
            "It needs what is sent to its address, so only a call there starts it."),
        (app, { host, task }) =>
          void app.act(() => tasksOf(app, host.environmentId).runNow(task.id), {
            say: `The prompt of ${task.title} is sent.`,
            busy: `Starting ${task.title}`,
          }),
        { terms: ["start", "now"] },
      ),
      forTask("pause", "Pause", ({ task }) => !task.paused, setPaused(true)),
      forTask("resume", "Go on with it", ({ task }) => task.paused, setPaused(false), {
        terms: ["resume", "unpause", "enable"],
      }),
      forTask(
        "thread",
        "Open last thread",
        ({ task }) => threadOf(task) !== null,
        (app, { task }) => {
          const ref = threadOf(task);
          if (ref) app.openThread(ref, { over: true });
        },
      ),
      forTask(
        "made-by",
        "Open the thread that made it",
        ({ task }) => task.madeBy !== null,
        (app, { task }) => {
          if (task.madeBy) app.openThread(task.madeBy, { over: true });
        },
      ),
      forTask(
        "address",
        "Copy its address",
        isWebhook,
        (app, { host, task }) => {
          if (!task.webhook) return;
          copyKey(app, task.webhook.address);
          if (task.webhook.localOnly)
            app.say(`Copied with its key. It only works on ${host.label} itself.`);
        },
        { terms: ["webhook", "url"] },
      ),
      {
        id: "task.peek",
        name: "Show its whole address for a moment",
        terms: ["webhook", "url", "token"],
        keys: ["l"],
        where: ["tasks"],
        on: "task",
        help: "show the address of a webhook for a moment",
        when: (app) => pageOf(app)?.task()?.task.webhook != null,
        run: (app) => pageOf(app)?.peek(),
      },
      forTask(
        "requests",
        "What was sent to it",
        isWebhook,
        (app, task) => void openDeliveries(app, task),
        {
          terms: ["webhook", "deliveries", "log"],
        },
      ),
      forTask("signature", "Who may start it", isWebhook, setSignature, {
        terms: ["webhook", "signature", "secret"],
      }),
      forTask("new-address", "Make a new address", isWebhook, newAddress, {
        terms: ["webhook", "token", "rotate"],
      }),
      forTask(
        "remove",
        "Delete",
        () => true,
        (app, { host, task }) =>
          app.open({
            kind: "choose",
            title: `Delete “${task.title}”?`,
            text: `It never runs again${task.webhook ? ", and its address stops working" : ""}. The threads it made stay.`,
            answers: [
              {
                key: "y",
                label: "Delete it",
                run: () =>
                  void app.act(() => tasksOf(app, host.environmentId).remove(task.id), {
                    say: `${task.title} is deleted.`,
                  }),
              },
              { key: "n", label: "Keep it", run: () => {} },
            ],
          }),
        { keys: ["x"], hint: "delete", help: "delete it" },
      ),
    ],
    (app) => pageOf(app)?.task()?.host.environmentId,
  );
