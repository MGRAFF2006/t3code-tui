/** What the interface's thread and the worker say to each other. Only plain data; the shapes are those of `types.ts`. */
import type { StashArea } from "../areas/stash/types.ts";
import type { LineArea } from "../areas/lines/types.ts";
import type { UploadStates } from "../areas/attachments/types.ts";
import type {
  EnvironmentId,
  MessageId,
  PlanId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { StartedFromPlan } from "../areas/rewind/types.ts";
import type { LiveTerminals } from "../areas/terminals/live.ts";
import type { OutputChunk } from "../areas/terminals/types.ts";
import type { ClientFolders } from "../files.ts";
import type {
  Attachment,
  AttachmentSource,
  Delivery,
  Failure,
  ModelChoice,
  Overview,
  SendResult,
  Signal,
  T3Client,
  ThreadHandle,
  ThreadRef,
} from "../types.ts";

/** Chosen by the interface, so that it can tell what became of a message when the worker dies on the way. */
export interface MessageInput {
  readonly id: string;
  readonly text: string;
  readonly attachments: ReadonlyArray<Attachment>;
}

export type StartInput = Parameters<T3Client["startThread"]>[0] &
  MessageInput & { readonly threadId: ThreadId };

export type Rewound =
  | {
      readonly ok: true;
      readonly text: string;
      readonly files: ReadonlyArray<AttachmentSource>;
    }
  | Failure;

/** A file of a draft and the machine it is for. */
export interface WantedFile {
  readonly environmentId: EnvironmentId;
  readonly file: Attachment;
}

/** A thread as the worker knows it: without the box, which stays with the keyboard. */
export type LiveThread = Omit<
  ThreadHandle,
  | "draft"
  | "answerBox"
  | "formBox"
  | "queuedBox"
  | "editsLeft"
  | "takeEdit"
  | "leaveEdit"
  | "bringEdit"
  | "send"
  | "redirect"
  | "rewind"
  | "implementPlan"
> & {
  send(
    input: MessageInput & { readonly delivery: Delivery; readonly fresh: boolean },
  ): Promise<SendResult>;
  redirect(
    input: MessageInput & { readonly shown: Parameters<ThreadHandle["redirect"]>[1] },
  ): Promise<SendResult>;
  rewind(messageId: MessageId, options: { readonly files: boolean }): Promise<Rewound>;
  implementPlan(
    planId: PlanId,
    where: "here" | "new thread",
    ids: { readonly id: string; readonly threadId: ThreadId },
  ): Promise<StartedFromPlan>;
};

export interface LiveClient extends Omit<
  T3Client,
  // The interface keeps the order of the projects; see `project-order.ts`.
  | "webPage"
  | "draftsOf"
  | "moveProject"
  | keyof StashArea
  | keyof LineArea
  | "overview"
  | "newDraft"
  | "copyFiles"
  | "takeBackStarts"
  | "newDrafts"
  | "open"
  | "startThread"
  | "terminal"
> {
  readonly overview: Signal<Overview>;
  open(ref: ThreadRef): LiveThread;
  startThread(input: StartInput): ReturnType<T3Client["startThread"]>;
  terminal: LiveTerminals["terminal"];
  /** Copies a file for a draft. */
  attach(source: AttachmentSource): Promise<Attachment | Failure>;
  readonly uploads: Signal<{ readonly files: UploadStates }>;
  wantUploads(files: ReadonlyArray<WantedFile>): void;
  retryUpload(id: string): void;
}

/** Things that change while they are open. Each is asked for by name, shows its state and has methods of its own. */
export interface Watched {
  readonly overview: readonly [];
  readonly older: readonly [];
  readonly placement: readonly [];
  readonly linkedThread: Parameters<T3Client["openLinked"]>;
  readonly settings: Parameters<T3Client["settings"]>;
  readonly machines: readonly [];
  readonly archivedThreads: readonly [];
  readonly tagFilter: Parameters<T3Client["tagFilter"]>;
  readonly access: Parameters<T3Client["access"]>;
  readonly forwards: Parameters<T3Client["forwards"]>;
  readonly diagnostics: Parameters<T3Client["diagnostics"]>;
  readonly storage: Parameters<T3Client["storage"]>;
  readonly previews: Parameters<T3Client["previews"]>;
  readonly devices: Parameters<T3Client["devices"]>;
  readonly scheduledTasks: Parameters<T3Client["scheduledTasks"]>;
  readonly workflows: Parameters<T3Client["workflows"]>;
  readonly workflowRun: Parameters<T3Client["workflowRun"]>;
  readonly reviewGuide: Parameters<T3Client["reviewGuide"]>;
  readonly scripts: Parameters<T3Client["scripts"]>;
  readonly tools: Parameters<T3Client["tools"]>;
  readonly secrets: Parameters<T3Client["secrets"]>;
  readonly agentSessions: Parameters<T3Client["agentSessions"]>;
  readonly voice: Parameters<T3Client["voice"]>;
  readonly transcribe: Parameters<T3Client["transcribe"]>;
  readonly speak: Parameters<T3Client["speak"]>;
  readonly forges: Parameters<T3Client["forges"]>;
  readonly repositoryAccount: Parameters<T3Client["repositoryAccount"]>;
  readonly signInForge: Parameters<T3Client["signInForge"]>;
  readonly trackers: Parameters<T3Client["trackers"]>;
  readonly prices: Parameters<T3Client["prices"]>;
  readonly generators: Parameters<T3Client["generators"]>;
  readonly limitSources: Parameters<T3Client["limitSources"]>;
  readonly agentSettings: Parameters<T3Client["agentSettings"]>;
  readonly machineLinks: Parameters<T3Client["machineLinks"]>;
  readonly knownMachines: readonly [];
  readonly connectKnown: Parameters<T3Client["connectKnown"]>;
  readonly addSsh: Parameters<T3Client["addSsh"]>;
  readonly sshQuestions: readonly [];
  readonly providers: Parameters<T3Client["providers"]>;
  readonly signInAgent: Parameters<T3Client["signInAgent"]>;
  readonly usage: Parameters<T3Client["usage"]>;
  readonly year: Parameters<T3Client["year"]>;
  readonly clone: Parameters<T3Client["clone"]>;
  readonly uploads: readonly [];
  readonly thread: readonly [ref: ThreadRef, foldUpdates?: boolean];
  readonly models: readonly [environmentId: EnvironmentId, projectId: ProjectId];
  readonly newThreadDefaults: readonly [environmentId: EnvironmentId, projectId: ProjectId];
  readonly search: readonly [open: ThreadRef | null];
  readonly suggest: Parameters<T3Client["suggest"]>;
  readonly diff: Parameters<T3Client["diff"]>;
  readonly git: Parameters<T3Client["git"]>;
  readonly agents: Parameters<T3Client["agents"]>;
  readonly pullRequests: Parameters<T3Client["pullRequests"]>;
  readonly pullRequest: Parameters<T3Client["pullRequest"]>;
  readonly pullRequestDiff: Parameters<T3Client["pullRequestDiff"]>;
  readonly issues: Parameters<T3Client["issues"]>;
  readonly issue: Parameters<T3Client["issue"]>;
  readonly terminals: readonly [];
  readonly terminal: Parameters<T3Client["terminal"]>;
}
export type WatchedName = keyof Watched;

export interface WorkerInput {
  readonly folders: ClientFolders;
  readonly t3Home: string | undefined;
  /** What the interface shows until the worker knows better. */
  readonly overview: Overview;
}

export type ToWorker =
  | {
      readonly type: "watch";
      readonly watch: number;
      readonly name: WatchedName;
      readonly args: ReadonlyArray<unknown>;
    }
  | { readonly type: "unwatch"; readonly watch: number }
  /** Someone wants the output of a terminal, from the start. */
  | { readonly type: "listen"; readonly watch: number }
  /** The last piece of output is drawn. */
  | { readonly type: "drained"; readonly watch: number }
  /** `watch` is null for the client itself. */
  | {
      readonly type: "call";
      readonly call: number;
      readonly watch: number | null;
      readonly method: string;
      readonly args: ReadonlyArray<unknown>;
    };

export type FromWorker =
  | { readonly type: "state"; readonly watch: number; readonly change: Change }
  | { readonly type: "models"; readonly watch: number; readonly models: ReadonlyArray<ModelChoice> }
  | { readonly type: "output"; readonly watch: number; readonly chunk: OutputChunk }
  | { readonly type: "answer"; readonly call: number; readonly value: unknown }
  /** The action broke. That is a mistake in this client; the worker goes on. */
  | { readonly type: "failed"; readonly call: number }
  /** The message is on disk and its draft is gone from there. */
  | {
      readonly type: "stored";
      readonly id: string;
      readonly draft: { readonly key: string; readonly text: string } | null;
    };

/** The difference between two states: whole fields, and lists row by row. */
export interface Change {
  /** The first state of this watch; what was there before does not count. */
  readonly first: boolean;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly lists: Readonly<Record<string, ListChange>>;
}

export interface ListChange {
  /** From here on `removed` rows give way to `rows`. */
  readonly at: number;
  readonly removed: number;
  readonly rows: ReadonlyArray<object>;
  /** Rows that changed in place, by their index in the new list. */
  readonly changed: ReadonlyArray<readonly [index: number, row: object]>;
  /** Text that got longer, by index: only the new part crosses. */
  readonly grown: ReadonlyArray<readonly [index: number, revision: number, text: string]>;
}
