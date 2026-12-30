import { type EnvironmentId, ProjectId, ScheduledTaskId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Failure, Project, Result, ThreadRef } from "../../types.ts";
import type {
  ScheduleArea,
  ScheduledTask,
  ScheduledTasksState,
  TaskInput,
  WebhookDeliveryDetails,
} from "./types.ts";
import { scheduleWords } from "./words.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const GONE = "This task was deleted.";

export interface ScheduleWorld {
  readonly now: number;
  readonly projects: () => ReadonlyArray<Project>;
  readonly model: ModelSelection;
  readonly labelOf: (model: ModelSelection) => string;
  /** Begins a thread, as a run would. */
  readonly start: (
    environmentId: EnvironmentId,
    projectId: ProjectId,
    prompt: string,
  ) => Promise<{ readonly ok: true; readonly ref: ThreadRef } | Failure>;
}

const DELIVERIES: ReadonlyArray<Omit<WebhookDeliveryDetails, "at">> = [
  {
    id: "delivery-2",
    outcome: "Started a run",
    ran: true,
    method: "POST",
    bytes: 214,
    problem: null,
    headers: { "content-type": "application/json", "x-event": "backup.failed" },
    query: "",
    body: '{\n  "dataset": "tank/backup",\n  "state": "failed"\n}',
    truncated: false,
    prompt: 'Look at this backup:\n{\n  "dataset": "tank/backup",\n  "state": "failed"\n}',
  },
  {
    id: "delivery-1",
    outcome: "Did not pass the filters",
    ran: false,
    method: "POST",
    bytes: 96,
    problem: null,
    headers: { "content-type": "application/json", "x-event": "backup.started" },
    query: "",
    body: '{ "dataset": "tank/backup", "state": "started" }',
    truncated: false,
    prompt: null,
  },
];

/** Four tasks: one a day, one that failed, one paused and one behind a web address. */
export function fakeSchedule(simulation: Simulation, world: ScheduleWorld): ScheduleArea {
  const machines = new Map<EnvironmentId, Source<ScheduledTasksState>>();
  let made = 0;
  const task = (
    environmentId: EnvironmentId,
    id: string,
    rest: Pick<ScheduledTask, "title" | "prompt" | "schedule"> & Partial<ScheduledTask>,
  ): ScheduledTask => {
    const project = world.projects().find((one) => one.environmentId === environmentId);
    const model = rest.model ?? world.model;
    return {
      id: ScheduledTaskId.make(id),
      environmentId,
      projectId: project?.id ?? ProjectId.make("none"),
      projectTitle: project?.title ?? "",
      when: scheduleWords(rest.schedule),
      paused: false,
      blocked: null,
      nextRunAt: null,
      lastRunAt: null,
      state: "never",
      problem: null,
      runs: 0,
      lastThread: null,
      thread: { kind: "new" },
      steers: false,
      workspace: { kind: "project" },
      model,
      modelLabel: world.labelOf(model),
      runtimeMode: "full-access",
      gate: null,
      webhook: null,
      madeBy: null,
      ...rest,
    };
  };
  const machine = (environmentId: EnvironmentId) => {
    const state =
      machines.get(environmentId) ??
      createSignal<ScheduledTasksState>({
        loading: false,
        problem: null,
        timeZone: "Europe/Berlin",
        tasks: [
          task(environmentId, "fake-task-night", {
            title: "Look at the backups",
            prompt: "Check whether every backup of last night is complete. Say only what is wrong.",
            schedule: { type: "fixed_time", timeOfDay: "06:30" },
            nextRunAt: world.now + 9 * HOUR,
            lastRunAt: world.now - 15 * HOUR,
            state: "succeeded",
            runs: 41,
            thread: { kind: "fresh", ref: null },
          }),
          task(environmentId, "fake-task-updates", {
            title: "Update the dependencies",
            prompt: "Update what is safe to update and open a pull request.",
            schedule: { type: "fixed_time", timeOfDay: "18:00", weekdays: [1, 4] },
            nextRunAt: world.now + 40 * HOUR,
            lastRunAt: world.now - 27 * HOUR,
            state: "failed",
            problem: "The worktree could not be created: the disk is full.",
            runs: 6,
            workspace: { kind: "worktree", base: null, fromOrigin: true },
          }),
          task(environmentId, "fake-task-alerts", {
            title: "Backup alerts",
            prompt: "Look at this backup:\n{{body}}",
            schedule: { type: "webhook", signature: null },
            lastRunAt: world.now - 3 * HOUR,
            state: "succeeded",
            runs: 3,
            webhook: {
              address: "https://homelab.example.ts.net/api/hooks/3f9c1e7a2b",
              localOnly: false,
              signed: false,
            },
          }),
          task(environmentId, "fake-task-tournament", {
            title: "Watch the tournament page",
            prompt: "Has the draw been published? Tell me the first fight of our club.",
            schedule: { type: "interval", everyMs: 30 * MINUTE },
            paused: true,
            lastRunAt: world.now - 50 * HOUR,
            state: "succeeded",
            runs: 12,
            thread: { kind: "continue", ref: null },
            steers: true,
          }),
        ],
      });
    machines.set(environmentId, state);
    return state;
  };
  return {
    scheduledTasks: (environmentId) => {
      const state = machine(environmentId);
      const find = (id: ScheduledTaskId) => state.get().tasks.find((one) => one.id === id);
      const patch = (id: ScheduledTaskId, change: Partial<ScheduledTask>) =>
        state.set({
          ...state.get(),
          tasks: state.get().tasks.map((one) => (one.id === id ? { ...one, ...change } : one)),
        });
      const on = (
        action: string,
        id: ScheduledTaskId,
        work: (one: ScheduledTask) => Result,
      ): Promise<Result> =>
        simulation.act(action, environmentId, () => {
          const one = find(id);
          return one ? work(one) : fail(GONE);
        });
      const ok = { ok: true } as const;
      const fields = ({ schedule, gate, projectId, ...input }: Partial<TaskInput>) => {
        const stored =
          schedule?.type === "webhook"
            ? {
                ...schedule,
                signature: schedule.signature
                  ? {
                      header: schedule.signature.header,
                      encoding: schedule.signature.encoding,
                      prefix: schedule.signature.prefix,
                    }
                  : null,
              }
            : schedule;
        return {
          ...input,
          ...(gate === undefined ? {} : { gate }),
          ...(input.model ? { modelLabel: world.labelOf(input.model) } : {}),
          ...(projectId === undefined
            ? {}
            : {
                projectId,
                projectTitle: world.projects().find((one) => one.id === projectId)?.title ?? "",
              }),
          ...(stored === undefined
            ? {}
            : {
                schedule: stored,
                when: scheduleWords(stored),
                nextRunAt: stored.type === "webhook" ? null : world.now + HOUR,
                webhook:
                  stored.type === "webhook"
                    ? {
                        address: "https://homelab.example.ts.net/api/hooks/77aa01",
                        localOnly: false,
                        signed: stored.signature !== null,
                      }
                    : null,
              }),
        };
      };
      return {
        get: state.get,
        subscribe: state.subscribe,
        create: (input) =>
          simulation.act("scheduledTasks.create", environmentId, () => {
            if (input.title.trim() === "" || input.prompt.trim() === "")
              return fail("A task needs a title and a prompt.");
            const id = ScheduledTaskId.make(`fake-task-${(made += 1)}`);
            const { title, prompt, ...rest } = input;
            const { schedule = { type: "interval" as const, everyMs: HOUR }, ...others } =
              fields(rest);
            state.set({
              ...state.get(),
              tasks: [
                ...state.get().tasks,
                task(environmentId, id, { title, prompt, schedule, ...others }),
              ],
            });
            return { ok: true as const, id };
          }),
        change: (id, change) =>
          on("scheduledTasks.change", id, () => {
            patch(id, fields(change));
            return ok;
          }),
        pause: (id, paused) =>
          on("scheduledTasks.pause", id, () => {
            patch(id, { paused });
            return ok;
          }),
        runNow: async (id) => {
          const result = await on("scheduledTasks.runNow", id, () => ok);
          const one = find(id);
          if (!result.ok || !one) return result;
          patch(id, { state: "running", lastRunAt: world.now, runs: one.runs + 1, problem: null });
          const started = await world.start(environmentId, one.projectId, one.prompt);
          patch(
            id,
            started.ok
              ? { lastThread: started.ref }
              : { state: "failed", problem: started.message },
          );
          return started.ok ? ok : started;
        },
        remove: (id) =>
          on("scheduledTasks.remove", id, () => {
            state.set({
              ...state.get(),
              tasks: state.get().tasks.filter((one) => one.id !== id),
            });
            return ok;
          }),
        newToken: (id) =>
          on("scheduledTasks.newToken", id, ({ webhook }) => {
            if (!webhook) return fail("Only a task with a web address has a token.");
            patch(id, {
              webhook: {
                ...webhook,
                address: `https://homelab.example.ts.net/api/hooks/new${(made += 1)}`,
              },
            });
            return ok;
          }),
        deliveries: (id) =>
          simulation.act("scheduledTasks.deliveries", environmentId, () => ({
            ok: true as const,
            deliveries: find(id)?.webhook
              ? DELIVERIES.map((one, index) => ({
                  id: one.id,
                  outcome: one.outcome,
                  ran: one.ran,
                  method: one.method,
                  bytes: one.bytes,
                  problem: one.problem,
                  at: world.now - (3 + index) * HOUR,
                }))
              : [],
          })),
        delivery: (_id, deliveryId) =>
          simulation.act("scheduledTasks.delivery", environmentId, () => {
            const index = DELIVERIES.findIndex((one) => one.id === deliveryId);
            const one = DELIVERIES[index];
            return one
              ? { ok: true as const, delivery: { ...one, at: world.now - (3 + index) * HOUR } }
              : fail("This request is not kept any more.");
          }),
        close: () => {},
      };
    },
  };
}
