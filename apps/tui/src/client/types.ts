/**
 * The seam between T3 data and the terminal interface: nothing above it knows Effect or RPC, nothing below it a terminal.
 * Text crosses as it is and can hold control characters, so the drawing layer cleans every string before measuring it.
 * What is below runs in a worker thread. Only plain data and promises cross.
 */
import type {
  EnvironmentId,
  MessageId,
  PlanId,
  ProjectId,
  RunId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  ProviderApprovalDecision,
  ProviderInteractionMode,
  RuntimeMode,
} from "@t3tools/contracts/providerPolicy";
import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { DiffArea } from "./areas/diffs/types.ts";
import type { FileArea } from "./areas/files/types.ts";
import type { GitArea } from "./areas/git/types.ts";
import type { ProjectArea, Workspace } from "./areas/projects/types.ts";
import type { HistoryActions } from "./areas/rewind/types.ts";
import type { SearchArea } from "./areas/search/types.ts";
import type { SettledArea } from "./areas/settled/types.ts";
import type { SuggestArea } from "./areas/suggest/types.ts";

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
  /** The machine refuses this client's access. Only the person may ask for new access: `signInLocal` or `pair`. */
  readonly signIn: boolean;
  /** One plain sentence for the person when something is wrong, with what they can do. */
  readonly problem: string | null;
}

export interface Project {
  readonly environmentId: EnvironmentId;
  readonly id: ProjectId;
  readonly title: string;
  readonly path: string;
  /** The machine's Scratch project, for threads that belong to no project. */
  readonly scratch: boolean;
}

/** One row of the thread list, already resolved with T3's own status rules and order. */
export interface ThreadRow {
  readonly ref: ThreadRef;
  readonly key: string;
  readonly title: string;
  readonly projectTitle: string;
  readonly hostLabel: string;
  readonly status: ThreadListStatus;
  /** A finished plan waits for the person ("Plan Ready"). */
  readonly planReady: boolean;
  /** Finished or failed since the person last looked. */
  readonly unread: boolean;
  readonly woke: boolean;
  readonly pinned: boolean;
  readonly shelf: "active" | "settled" | "snoozed";
  /** When a snoozed thread comes back. */
  readonly snoozedUntil: number | null;
  /** A command runs in one of the thread's T3 terminals. */
  readonly terminalRunning: boolean;
  readonly hasDraft: boolean;
  readonly branch: string | null;
  /** T3's activity time: the last message or run. A rename does not move it. */
  readonly updatedAt: number;
  /** Set while working: when the current run started. */
  readonly runningSince: number | null;
}

export interface Overview {
  /** Something that stops the whole client, such as an unreadable file of saved machines. */
  readonly problem: string | null;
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
      /** The agent asked, but what it wants to do has not arrived yet. Until then only a refusal is possible. */
      readonly loading: boolean;
      /** The exact command, or the files, that would run or change. Never shortened here. */
      readonly detail: string | null;
      /** Why the agent wants it, in the agent's words. */
      readonly reason: string | null;
      /** Set when it can no longer be answered, with what to do instead. */
      readonly blocked: string | null;
      readonly decisions: ReadonlyArray<{
        readonly id: ProviderApprovalDecision;
        readonly label: string;
        /** Saved as a rule for the whole project, not only this thread. */
        readonly project: boolean;
        readonly warning: string | null;
      }>;
    }
  | {
      readonly kind: "question";
      readonly id: RuntimeRequestId;
      readonly blocked: string | null;
      /** The person may close it without answering. */
      readonly dismissible: boolean;
      readonly questions: ReadonlyArray<{
        readonly id: string;
        readonly header: string;
        readonly text: string;
        /** `value` goes into the answer; it can differ from the label. */
        readonly options: ReadonlyArray<{
          readonly value: string;
          readonly label: string;
          readonly description: string;
        }>;
        readonly multiple: boolean;
        readonly freeText: boolean;
        readonly required: boolean;
      }>;
    };

/** The answer to one question. Text wins over selected options, as in the other clients. */
export interface Answer {
  readonly selected: ReadonlyArray<string>;
  readonly text: string;
}

/** A file or image on its way into a message, copied when it was added. */
export interface Attachment {
  readonly id: string;
  readonly type: "image" | "file";
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
}
export type AttachmentSource =
  | { readonly path: string }
  | { readonly name: string; readonly bytes: Uint8Array };

/** What is typed into a box but not sent, kept on this machine and restored after a crash. */
export interface Draft extends Signal<string> {
  set(text: string): void;
  readonly attachments: Signal<ReadonlyArray<Attachment>>;
  attach(source: AttachmentSource): Promise<Result>;
  detach(id: string): void;
}

export interface Task {
  readonly id: string;
  readonly text: string;
  readonly status: "pending" | "running" | "completed";
}

/** How a piece of work stands. `idle` is a subagent that waits for more to do. */
export type WorkState = "running" | "done" | "failed" | "declined" | "stopped" | "idle";

interface EntryBase {
  /** Unique within the thread and the same for as long as it is open. A view can hold its place by it. */
  readonly key: string;
  /** Another number whenever anything in the entry changed. Lines can be kept by key, revision and width. */
  readonly revision: number;
  readonly at: number;
  /** The turn it belongs to. */
  readonly runId: RunId | null;
}

/**
 * One thing in a conversation, in reading order. T3's shared rules decide what is there, what is folded and how it is
 * worded; only the shape is ours. `more` says that `detail(key)` has text to show.
 */
export type Entry = EntryBase &
  (
    | {
        readonly kind: "message";
        readonly id: MessageId;
        /** `other` is another thread's agent, a schedule or a workflow. */
        readonly from: "you" | "agent" | "other";
        /** Markdown, complete. It only grows while `streaming`. */
        readonly text: string;
        readonly streaming: boolean;
        readonly steered: boolean;
        readonly attachments: ReadonlyArray<Attachment>;
        /** The thread the message came from. */
        readonly thread: ThreadRef | null;
      }
    /** A turn's work behind one line, "Worked for 2m 31s". What follows until the answer is there while it is open. */
    | {
        readonly kind: "fold";
        readonly label: string;
        readonly open: boolean;
        readonly agents: { readonly active: number; readonly total: number } | null;
      }
    /** Neighbouring calls behind one line. Their entries follow while it is open. */
    | {
        readonly kind: "work";
        readonly label: string;
        readonly open: boolean;
        readonly state: "running" | "done" | "failed";
        /** What the agent thinks right now, one line. */
        readonly thought: string | null;
        readonly startedAt: number;
        readonly endedAt: number | null;
      }
    | {
        readonly kind: "tool";
        readonly action: "command" | "edit" | "read" | "search" | "web" | "browser" | "other";
        readonly label: string;
        readonly state: WorkState;
        /** Belongs to the open `work` line above it. */
        readonly grouped: boolean;
        readonly startedAt: number;
        readonly endedAt: number | null;
        readonly more: boolean;
      }
    | {
        readonly kind: "thought";
        /** The first line. */
        readonly text: string;
        readonly live: boolean;
        readonly grouped: boolean;
        readonly startedAt: number;
        readonly endedAt: number | null;
        readonly more: boolean;
      }
    /** The agent works and has nothing to show yet: "Thinking", "Starting Claude", "Waiting for 2 agents". */
    | { readonly kind: "busy"; readonly label: string }
    /** A proposed plan. `detail(key)` is its Markdown. */
    | {
        readonly kind: "plan";
        readonly planId: PlanId;
        readonly title: string;
        readonly live: boolean;
      }
    | { readonly kind: "tasks"; readonly tasks: ReadonlyArray<Task> }
    /** The files a finished turn changed: `diff(ref, { kind: "turn", runId })`. */
    | {
        readonly kind: "changes";
        readonly runId: RunId;
        readonly files: number;
        readonly additions: number;
        readonly deletions: number;
      }
    /** "2 more agents": opens and closes the finished ones above it. */
    | { readonly kind: "subagents"; readonly label: string; readonly open: boolean }
    | {
        readonly kind: "subagent";
        readonly label: string;
        readonly state: WorkState;
        /** What it does now or what came out, one line. */
        readonly progress: string | null;
        /** Its own conversation, when T3 has one. */
        readonly thread: ThreadRef | null;
        readonly startedAt: number;
        readonly endedAt: number | null;
        readonly more: boolean;
      }
    | {
        readonly kind: "error";
        readonly text: string;
        /** What the provider says to do, or the rest of its message. */
        readonly hint: string | null;
        /** The agent tries again by itself. */
        readonly retrying: boolean;
        readonly more: boolean;
      }
    | {
        readonly kind: "notice";
        readonly text: string;
        readonly level: "info" | "warning" | "error";
        /** A thread it talks about. */
        readonly thread: ThreadRef | null;
        readonly more: boolean;
      }
    /** Waits for the running turn to end. `key` is what the queue actions take. */
    | { readonly kind: "queued"; readonly text: string }
    /** Sent from here and not confirmed yet. `key` is what `retryUnconfirmed` and `discardUnconfirmed` take. */
    | {
        readonly kind: "unconfirmed";
        readonly text: string;
        readonly attachments: ReadonlyArray<Attachment>;
        /** null while it is on its way or waits for the connection. Set when the server refused it. */
        readonly problem: string | null;
      }
    /** Something T3 shows in the browser and this client does not draw yet. */
    | { readonly kind: "elsewhere"; readonly what: string; readonly label: string }
  );
export type EntryKind = Entry["kind"];

export interface OpenThread {
  readonly ref: ThreadRef;
  readonly title: string;
  readonly freshness: Freshness;
  readonly loading: boolean;
  readonly problem: string | null;
  /** The conversation. Entries that did not change stay the same objects. */
  readonly entries: ReadonlyArray<Entry>;
  readonly hasEarlier: boolean;
  readonly loadingEarlier: boolean;
  /** How far this state reaches, in the server's time. Hand it to `seen` once it is drawn. 0 while cached. */
  readonly upTo: number;
  /** When the person last saw this thread, taken when it was opened. Later entries are new. */
  readonly seenAt: number | null;
  readonly running: boolean;
  /** When the current work started. */
  readonly runningSince: number | null;
  readonly requests: ReadonlyArray<Request>;
  /** After Stop the queue waits until the person resumes it. */
  readonly queuePaused: boolean;
  /** What `send` accepts right now. Idle threads only take `send`. */
  readonly deliveries: ReadonlyArray<Delivery>;
  readonly settings: ThreadSettings;
  readonly contextUsedPercent: number | null;
  /** This thread in the web app its machine serves. null while the machine's address is unknown. */
  readonly webUrl: string | null;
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
  /** Why it cannot run now, in one sentence. null when it can. */
  readonly unavailable: string | null;
  /** The one a new thread starts with. */
  readonly isDefault: boolean;
  readonly runtimeModes: ReadonlyArray<RuntimeMode>;
  readonly planMode: boolean;
  /** Change one with `withModelOption` from `client/model-option.ts`. */
  readonly options: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly value: string | boolean | null;
    readonly choices: ReadonlyArray<{ readonly value: string | boolean; readonly label: string }>;
  }>;
}

/** `send` lets T3 choose: start when idle, otherwise what the server does with a follow-up. */
export type Delivery = "send" | "steer" | "queue" | "restart";

/** Every action resolves to a result; it never throws at the interface. */
export type Result = { readonly ok: true } | Failure;
/** `note` says what the person still has to do on the other machine. */
export type ForgetResult = { readonly ok: true; readonly note: string | null } | Failure;
export interface Failure {
  readonly ok: false;
  readonly message: string;
}

/**
 * `waiting` means the text is safe on disk and goes out once the connection is back; it shows as an `unconfirmed` entry.
 * `delivery` is what really happened, which can differ from what was asked.
 */
export type SendResult =
  | {
      readonly ok: true;
      /** The message id, also the key of the entry. */
      readonly id: string;
      readonly state: "delivered" | "waiting";
      readonly delivery: Delivery;
    }
  | Failure;

export interface ThreadHandle extends Signal<OpenThread>, HistoryActions {
  /**
   * The person sees the thread and this much of it is drawn: pass the drawn state's `upTo`, after every draw. Results
   * up to there are no longer new. What arrived since then stays unread.
   */
  seen(upTo: number): void;
  /** The thread is no longer on screen, or the terminal lost the focus. */
  hidden(): void;
  /** Opens or closes a `fold`, `work` or `subagents` entry. */
  toggle(key: string): void;
  /** Puts older entries in front. The entries already there keep their keys. Fails after some 5,000
   * entries. */
  loadEarlier(): Promise<Result>;
  /** Full text of an entry. null when there is none or it cannot be read now. */
  detail(key: string): Promise<string | null>;
  /** Takes the draft's attachments along. Storing the message and removing the draft is one step on disk. */
  send(text: string, delivery: Delivery): Promise<SendResult>;
  /**
   * For a message written while an approval waits: declines it, then tells the agent what to do instead. A queued message
   * waits behind the approval, and whether a steer gets past it depends on the provider. Fails while offline.
   *
   * `shown` are the approvals the person saw while writing. Only those are declined; when another one waits by then,
   * nothing is sent, so nobody refuses what they never read.
   */
  redirect(text: string, shown: ReadonlyArray<RuntimeRequestId>): Promise<SendResult>;
  retryUnconfirmed(id: string): Promise<SendResult>;
  /** Gives up on a message. A message that may have left stays until the server answers. */
  discardUnconfirmed(id: string): Promise<Result>;
  interrupt(): Promise<Result>;
  decide(id: RuntimeRequestId, decision: ProviderApprovalDecision): Promise<Result>;
  answer(
    id: RuntimeRequestId,
    /** By question id. */
    answers: Readonly<Record<string, Answer>>,
  ): Promise<Result>;
  dismiss(id: RuntimeRequestId): Promise<Result>;
  editQueued(id: string, text: string): Promise<Result>;
  cancelQueued(id: string): Promise<Result>;
  /** Steers the running turn with it, or starts it when nothing runs. */
  sendQueuedNow(id: string): Promise<Result>;
  /** Puts it before another queued message, or last. */
  moveQueued(id: string, before: string | null): Promise<Result>;
  resumeQueue(): Promise<Result>;
  readonly models: Signal<ReadonlyArray<ModelChoice>>;
  setModel(selection: ModelSelection): Promise<Result>;
  setRuntimeMode(mode: RuntimeMode): Promise<Result>;
  setInteractionMode(mode: ProviderInteractionMode): Promise<Result>;
  readonly draft: Draft;
  close(): void;
}

/** Each area has its own folder under `areas` with its types, its live part and its part of the fake. */
export interface T3Client
  extends SettledArea, SearchArea, SuggestArea, DiffArea, ProjectArea, FileArea, GitArea {
  /** Available at once from the cache on disk, before any connection. */
  readonly overview: Signal<Overview>;
  open(ref: ThreadRef): ThreadHandle;
  startThread(input: {
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
    readonly text: string;
    readonly model: ModelSelection | null;
    readonly workspace: Workspace;
  }): Promise<(SendResult & { readonly ok: true; readonly ref: ThreadRef }) | Failure>;
  settle(ref: ThreadRef, settled: boolean): Promise<Result>;
  /** Until a time in milliseconds, or null to wake it now. */
  snooze(ref: ThreadRef, until: number | null): Promise<Result>;
  markUnread(ref: ThreadRef): Promise<Result>;
  rename(ref: ThreadRef, title: string): Promise<Result>;
  modelsFor(environmentId: EnvironmentId, projectId: ProjectId): Signal<ReadonlyArray<ModelChoice>>;
  /** The box for a new thread in this project. `startThread` takes its attachments when the text is the draft's. */
  newDraft(environmentId: EnvironmentId, projectId: ProjectId): Draft;
  /**
   * Connects to the T3 server of this machine, for every start of the client. The first time it signs in by itself. It
   * never brings back access that was taken away or a machine the person removed.
   */
  connectLocal(): Promise<Result>;
  /** The person asked for access to this machine, again or for the first time. */
  signInLocal(): Promise<Result>;
  pair(url: string): Promise<Result>;
  retry(environmentId: EnvironmentId): void;
  /** Ends this client's access there and removes the machine with its credential, cache and drafts from here. */
  forget(environmentId: EnvironmentId): Promise<ForgetResult>;
  close(): Promise<void>;
}
