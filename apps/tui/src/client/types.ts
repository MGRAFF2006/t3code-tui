/**
 * The seam between T3 data and the terminal interface. Everything above it draws and reads keys and knows no Effect,
 * RPC or cache. Everything below it knows no terminal. The interface may grow; the direction of knowledge may not change.
 */
import type {
  EnvironmentId,
  ModelSelection,
  ProjectId,
  ProviderInteractionMode,
  RuntimeMode,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts";
import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ThreadFeedEntry } from "@t3tools/client-runtime/work-log/threadFeed";

/** A value that can be read now and watched. `get` returns the same object until something changed. */
export interface Signal<A> {
  get(): A;
  subscribe(listener: () => void): () => void;
}

export interface ThreadRef {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}

export type Freshness = "cached" | "live";

export interface Host {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly phase: "connecting" | "connected" | "reconnecting" | "offline" | "blocked";
  /** One plain sentence for the person when something is wrong, with what they can do. */
  readonly problem: string | null;
}

export interface Project {
  readonly environmentId: EnvironmentId;
  readonly id: ProjectId;
  readonly title: string;
  readonly path: string;
}

/** One row of the thread list, already resolved with T3's own status rules and order. */
export interface ThreadRow {
  readonly ref: ThreadRef;
  readonly key: string;
  readonly title: string;
  readonly projectTitle: string;
  readonly hostLabel: string;
  readonly status: ThreadListStatus;
  /** Finished or failed since the person last looked. */
  readonly unread: boolean;
  readonly woke: boolean;
  readonly pinned: boolean;
  readonly shelf: "active" | "settled" | "snoozed";
  readonly terminalRunning: boolean;
  readonly hasDraft: boolean;
  readonly branch: string | null;
  readonly updatedAt: number;
  /** Set while working: when the current run started. */
  readonly runningSince: number | null;
}

export interface Overview {
  readonly freshness: Freshness;
  readonly hosts: ReadonlyArray<Host>;
  readonly projects: ReadonlyArray<Project>;
  /** In T3's order across projects: pinned, then active, then the rest. */
  readonly threads: ReadonlyArray<ThreadRow>;
}

export type Request =
  | {
      readonly kind: "approval";
      readonly id: RuntimeRequestId;
      readonly title: string;
      /** The exact command, or the files, that would run or change. Never shortened here. */
      readonly detail: string | null;
      readonly decisions: ReadonlyArray<{ readonly id: string; readonly label: string }>;
    }
  | {
      readonly kind: "question";
      readonly id: RuntimeRequestId;
      readonly questions: ReadonlyArray<{
        readonly id: string;
        readonly header: string;
        readonly text: string;
        readonly options: ReadonlyArray<{ readonly label: string; readonly description: string }>;
        readonly multiple: boolean;
        readonly freeText: boolean;
      }>;
    };

export interface QueuedMessage {
  readonly id: string;
  readonly text: string;
}

export interface OpenThread {
  readonly ref: ThreadRef;
  readonly freshness: Freshness;
  readonly loading: boolean;
  readonly problem: string | null;
  /** T3's shared feed: messages, folded work groups, plans. */
  readonly feed: ReadonlyArray<ThreadFeedEntry>;
  readonly hasEarlier: boolean;
  readonly loadingEarlier: boolean;
  readonly running: boolean;
  readonly requests: ReadonlyArray<Request>;
  readonly queued: ReadonlyArray<QueuedMessage>;
  /** Sent from here and not yet confirmed by the server. */
  readonly unconfirmed: ReadonlyArray<{ readonly id: string; readonly text: string; readonly problem: string | null }>;
  readonly settings: ThreadSettings;
  readonly contextUsedPercent: number | null;
}

export interface ThreadSettings {
  readonly model: ModelSelection;
  readonly modelLabel: string;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
}

export interface ModelChoice {
  readonly selection: ModelSelection;
  readonly label: string;
  readonly providerLabel: string;
  readonly unavailable: string | null;
  readonly options: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly value: string | boolean | null;
    readonly choices: ReadonlyArray<{ readonly value: string | boolean; readonly label: string }>;
  }>;
}

export type Delivery = "send" | "steer" | "queue" | "restart";

/** Every action resolves to a result; it never throws at the interface. */
export type Result = { readonly ok: true } | { readonly ok: false; readonly message: string };

export interface ThreadHandle extends Signal<OpenThread> {
  /** Tells the server the person is looking at it, which clears Done and Woke. */
  setVisible(visible: boolean): void;
  toggleGroup(groupId: string): void;
  loadEarlier(): Promise<Result>;
  /** Full text of one folded or shortened entry. */
  detail(activityId: string): Promise<string | null>;
  send(text: string, delivery: Delivery): Promise<Result>;
  interrupt(): Promise<Result>;
  decide(id: RuntimeRequestId, decision: string): Promise<Result>;
  answer(
    id: RuntimeRequestId,
    answers: Readonly<Record<string, ReadonlyArray<string>>>,
  ): Promise<Result>;
  editQueued(id: string, text: string): Promise<Result>;
  cancelQueued(id: string): Promise<Result>;
  sendQueuedNow(id: string): Promise<Result>;
  readonly models: Signal<ReadonlyArray<ModelChoice>>;
  setModel(selection: ModelSelection): Promise<Result>;
  setRuntimeMode(mode: RuntimeMode): Promise<Result>;
  setInteractionMode(mode: ProviderInteractionMode): Promise<Result>;
  /** Kept on this machine per thread and restored after a crash. */
  readonly draft: { get(): string; set(text: string): void };
  close(): void;
}

export interface T3Client {
  /** Available at once from the cache on disk, before any connection. */
  readonly overview: Signal<Overview>;
  open(ref: ThreadRef): ThreadHandle;
  startThread(input: {
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
    readonly text: string;
    readonly model: ModelSelection | null;
    readonly worktree: boolean;
  }): Promise<Result & { readonly ref?: ThreadRef }>;
  modelsFor(environmentId: EnvironmentId, projectId: ProjectId): Signal<ReadonlyArray<ModelChoice>>;
  /** Signs in to the T3 server of this machine without asking the person. */
  connectLocal(): Promise<Result>;
  pair(url: string): Promise<Result>;
  retry(environmentId: EnvironmentId): void;
  close(): Promise<void>;
}
