/** Runs of the workflows a machine has: work in several steps, with agents and questions to a person. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Result, Signal, ThreadRef } from "../../types.ts";

export interface WorkflowQuestion {
  /** Goes into `answer`, with the run. */
  readonly name: string;
  readonly title: string;
  /** Markdown. */
  readonly body: string | null;
  readonly links: ReadonlyArray<{ readonly label: string; readonly url: string }>;
  readonly choices: ReadonlyArray<{
    readonly value: string;
    readonly explanation: string | null;
    /** T3 refuses this choice without a reason. */
    readonly needsReason: boolean;
  }>;
  readonly askedAt: number;
  /** Where to talk it through before answering. */
  readonly thread: ThreadRef | null;
}

export interface WorkflowRun {
  readonly id: string;
  readonly workflow: string;
  readonly title: string;
  readonly state:
    | "running"
    | "waiting"
    | "paused"
    | "completed"
    | "stopped"
    | "skipped"
    | "cancelled";
  /** Where it is, in a line: "Review the change", "Waits for you", or why it is paused. */
  readonly stage: string;
  /** Steps that are over, and how many of them failed. */
  readonly done: number;
  readonly failed: number;
  /** What came out, on the first lines. All of it is in the details. */
  readonly result: string | null;
  readonly questions: ReadonlyArray<WorkflowQuestion>;
  /** This run or one it started needs the person: a question is open or it is paused. */
  readonly needsYou: boolean;
  /** The run that started this one. */
  readonly parent: string | null;
  /** What it is about: an issue, a pull request, an address. */
  readonly about: { readonly title: string; readonly url: string | null } | null;
  /** A paused run goes on by itself then. */
  readonly resumesAt: number | null;
  readonly canResume: boolean;
  readonly canCancel: boolean;
  readonly startedAt: number;
  readonly updatedAt: number;
  readonly endedAt: number | null;
}

export interface WorkflowStep {
  readonly name: string;
  readonly kind: "step" | "wait" | "agent" | "ask" | "sleep" | "queue";
  readonly state: "running" | "completed" | "failed";
  readonly attempts: number;
  readonly detail: string | null;
  /** The thread an agent worked in. */
  readonly thread: ThreadRef | null;
  readonly result: string | null;
  readonly startedAt: number;
  readonly endedAt: number | null;
}

export interface WorkflowRunDetails {
  readonly run: WorkflowRun;
  readonly steps: ReadonlyArray<WorkflowStep>;
  /** Whole, as Markdown or JSON. */
  readonly result: string | null;
  /** What it touched on its way. */
  readonly touched: ReadonlyArray<{
    readonly title: string;
    readonly url: string | null;
    readonly thread: ThreadRef | null;
    readonly state: string | null;
  }>;
}

export interface WorkflowsState {
  readonly loading: boolean;
  readonly problem: string | null;
  /** Workflows are switched off on the machine, or its T3 is too old for them. */
  readonly unavailable: string | null;
  readonly workflows: ReadonlyArray<{
    readonly name: string;
    /** "every 1h", "webhook issues". Empty when only a person starts it. */
    readonly triggers: ReadonlyArray<string>;
  }>;
  /** Those that need the person first, then the ones at work, then the ended ones, newest first in each. */
  readonly runs: ReadonlyArray<WorkflowRun>;
  /** Runs that need the person and are too old for the list. */
  readonly unlisted: number;
  /** The file with the workflows does not load; the last good version still runs. */
  readonly definitionProblem: string | null;
}

export interface Workflows extends Signal<WorkflowsState> {
  readonly answer: (
    runId: string,
    name: string,
    choice: string,
    reason?: string,
  ) => Promise<Result>;
  readonly resume: (runId: string) => Promise<Result>;
  readonly cancel: (runId: string, reason?: string) => Promise<Result>;
  readonly close: () => void;
}

/** Follows the run while it is open. */
export interface OpenWorkflowRun
  extends Signal<{
    readonly loading: boolean;
    readonly problem: string | null;
    readonly details: WorkflowRunDetails | null;
  }> {
  readonly close: () => void;
}

export interface WorkflowArea {
  readonly workflows: (environmentId: EnvironmentId) => Workflows;
  readonly workflowRun: (environmentId: EnvironmentId, runId: string) => OpenWorkflowRun;
}
