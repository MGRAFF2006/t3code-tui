/** Prompts that T3 sends by itself: at a time, again and again, or when a web address is called. */
import type { EnvironmentId, ProjectId, ScheduledTaskId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type {
  ScheduledTaskSchedule,
  ScheduledTaskUpsertSchedule,
} from "@t3tools/contracts/scheduledTask";
import type { Failure, Result, Signal, ThreadRef } from "../../types.ts";
import type { Workspace } from "../projects/types.ts";

export type TaskSchedule = ScheduledTaskSchedule;

/** Where a run goes. */
export type TaskThread =
  /** A new thread for every run. */
  | { readonly kind: "new" }
  /** All runs in one thread, as one conversation. `ref` null: the first run begins it. */
  | { readonly kind: "continue"; readonly ref: ThreadRef | null }
  /** All runs in one thread, each without what the earlier ones said. */
  | { readonly kind: "fresh"; readonly ref: ThreadRef | null };

export interface ScheduledTask {
  readonly id: ScheduledTaskId;
  readonly environmentId: EnvironmentId;
  readonly title: string;
  readonly prompt: string;
  readonly projectId: ProjectId;
  readonly projectTitle: string;
  readonly schedule: TaskSchedule;
  /** "Weekdays at 09:00", "Every 2 hours", "Once, 2026-12-31 09:00", "On webhook". */
  readonly when: string;
  readonly paused: boolean;
  /** Why it cannot run although it is not paused. */
  readonly blocked: string | null;
  readonly nextRunAt: number | null;
  readonly lastRunAt: number | null;
  /** `queued`: the last prompt still waits in its thread. */
  readonly state: "never" | "queued" | "running" | "succeeded" | "failed";
  /** Why the last run failed. */
  readonly problem: string | null;
  readonly runs: number;
  /** Where the last run went. null when that is not known, or the thread is not in the list any more. */
  readonly lastThread: ThreadRef | null;
  readonly thread: TaskThread;
  /** Only for `continue`: joins the turn that is running, instead of waiting for its end. */
  readonly steers: boolean;
  readonly workspace: Workspace;
  readonly model: ModelSelection;
  readonly modelLabel: string;
  readonly runtimeMode: RuntimeMode;
  /** A command that runs before. The task only runs when it ends with 0. */
  readonly gate: string | null;
  readonly webhook: {
    /** Holds the token: whoever knows it can start the task. */
    readonly address: string;
    /** The machine is only reachable from itself, so `address` works nowhere else. */
    readonly localOnly: boolean;
    /** Requests have to be signed, and the secret for it is stored. */
    readonly signed: boolean;
  } | null;
  /** The thread whose agent made it. null when a person did. */
  readonly madeBy: ThreadRef | null;
}

export interface TaskInput {
  readonly title: string;
  readonly prompt: string;
  readonly projectId: ProjectId;
  /** With a `secret` in the signature of a webhook, which is sent once and never shown again. */
  readonly schedule: ScheduledTaskUpsertSchedule;
  readonly thread: TaskThread;
  readonly steers: boolean;
  readonly workspace: Workspace;
  readonly model: ModelSelection;
  readonly runtimeMode: RuntimeMode;
  readonly gate: string | null;
}

/** One request to the address of a task. */
export interface WebhookDelivery {
  readonly id: string;
  readonly at: number;
  /** "Started a run", "Did not pass the filters". */
  readonly outcome: string;
  readonly ran: boolean;
  readonly method: string;
  readonly bytes: number;
  readonly problem: string | null;
}

export interface WebhookDeliveryDetails extends WebhookDelivery {
  readonly headers: Readonly<Record<string, string>>;
  readonly query: string;
  readonly body: string;
  readonly truncated: boolean;
  /** What the agent got. null when no run began. */
  readonly prompt: string | null;
}

export interface ScheduledTasksState {
  readonly loading: boolean;
  readonly problem: string | null;
  /** The next one to run first, then those without a time. */
  readonly tasks: ReadonlyArray<ScheduledTask>;
  /** The zone of the times in `when`, which is the machine's. */
  readonly timeZone: string | null;
}

export interface ScheduledTasks extends Signal<ScheduledTasksState> {
  readonly create: (
    input: TaskInput,
  ) => Promise<{ readonly ok: true; readonly id: ScheduledTaskId } | Failure>;
  /** Only what is given changes. Fails when somebody deleted the task meanwhile. */
  readonly change: (id: ScheduledTaskId, change: Partial<TaskInput>) => Promise<Result>;
  readonly pause: (id: ScheduledTaskId, paused: boolean) => Promise<Result>;
  /** Comes back when the prompt is sent, not when the agent is done. Works for a paused task too. */
  readonly runNow: (id: ScheduledTaskId) => Promise<Result>;
  readonly remove: (id: ScheduledTaskId) => Promise<Result>;
  /** The old address stops working at once: ask before. */
  readonly newToken: (id: ScheduledTaskId) => Promise<Result>;
  /** The last requests, newest first. */
  readonly deliveries: (
    id: ScheduledTaskId,
  ) => Promise<
    { readonly ok: true; readonly deliveries: ReadonlyArray<WebhookDelivery> } | Failure
  >;
  readonly delivery: (
    id: ScheduledTaskId,
    deliveryId: string,
  ) => Promise<{ readonly ok: true; readonly delivery: WebhookDeliveryDetails } | Failure>;
  readonly close: () => void;
}

export interface ScheduleArea {
  readonly scheduledTasks: (environmentId: EnvironmentId) => ScheduledTasks;
}
