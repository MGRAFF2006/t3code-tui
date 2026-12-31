/**
 * The seam between T3 data and the terminal interface: nothing above it knows Effect or RPC, nothing below it a terminal.
 * Text crosses as it is and can hold control characters, so the drawing layer cleans every string before measuring it.
 * What is below runs in a worker thread. Only plain data and promises cross.
 */
import type { Entry } from "./entry-types.ts";
import type {
  EnvironmentId,
  MessageId,
  ProjectId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { AuthEnvironmentScope } from "@t3tools/contracts/auth";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  ProviderApprovalDecision,
  ProviderInteractionMode,
  ProviderRequestKind,
  RuntimeMode,
} from "@t3tools/contracts/providerPolicy";
import type { TerminalArea } from "./areas/terminals/types.ts";
import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { AttachmentArea, ToolImages, UploadStates } from "./areas/attachments/types.ts";
import type { AgentArea } from "./areas/agents/types.ts";
import type { CloneArea } from "./areas/clone/types.ts";
import type { WorktreeArea } from "./areas/worktrees/types.ts";
import type { RepositoryArea } from "./areas/repositories/types.ts";
import type { PromptArea } from "./areas/prompts/types.ts";
import type { StashArea } from "./areas/stash/types.ts";
import type { LineArea } from "./areas/lines/types.ts";
import type { ProvidersArea } from "./areas/providers/types.ts";
import type { UsageArea } from "./areas/usage/types.ts";
import type { YearArea } from "./areas/year/types.ts";
import type { HandOff, LinkArea, Offer } from "./areas/links/types.ts";
import type { AccessArea } from "./areas/access/types.ts";
import type { DeviceArea } from "./areas/devices/types.ts";
import type { DiagnosticsArea } from "./areas/diagnostics/types.ts";
import type { LinkedArea } from "./areas/linked/types.ts";
import type { PlacementArea } from "./areas/placement/types.ts";
import type { PreviewArea } from "./areas/previews/types.ts";
import type { StorageArea } from "./areas/storage/types.ts";
import type { ForwardArea } from "./areas/forwards/types.ts";
import type { ScheduleArea } from "./areas/schedule/types.ts";
import type { WorkflowArea } from "./areas/workflows/types.ts";
import type { WorkflowAboutArea } from "./areas/workflows/about.ts";
import type { GuideArea } from "./areas/guide/types.ts";
import type { GroupArea } from "./areas/manage/groups.ts";
import type { ScriptArea } from "./areas/scripts/types.ts";
import type { ToolArea } from "./areas/tools/types.ts";
import type { SecretActions, SecretArea } from "./areas/secrets/types.ts";
import type { AgentSettingsArea } from "./areas/agent-settings/types.ts";
import type { AcpArea } from "./areas/acp/types.ts";
import type { VoiceArea } from "./areas/voice/types.ts";
import type { ForgeArea } from "./areas/forges/types.ts";
import type { TrackerArea } from "./areas/trackers/types.ts";
import type { PriceArea } from "./areas/prices/types.ts";
import type { ServiceArea } from "./areas/services/types.ts";
import type { EarlierArea } from "./areas/earlier/types.ts";
import type { WorkflowDefinitionArea } from "./areas/workflows/definitions.ts";
import type { ManageArea, ManagedRow } from "./areas/manage/types.ts";
import type { KnownArea } from "./areas/known/types.ts";
import type { MachinesArea } from "./areas/machines/types.ts";
import type { SettingsArea } from "./areas/settings/types.ts";
import type { DiffArea } from "./areas/diffs/types.ts";
import type { FileArea } from "./areas/files/types.ts";
import type { GitArea } from "./areas/git/types.ts";
import type { IssueArea, LinkedIssue } from "./areas/issues/types.ts";
import type { LinkActions, LinkedPullRequest, PullRequestArea } from "./areas/pulls/types.ts";
import type { ProjectArea, Workspace } from "./areas/projects/types.ts";
import type { HistoryActions } from "./areas/rewind/types.ts";
import type { SearchArea } from "./areas/search/types.ts";
import type { Setup, SetupActions } from "./areas/setup/types.ts";
import type { GuestActions, GuestArea, GuestRequest, GuestShare } from "./areas/guests/types.ts";
import type { AskActions, FeedbackRequest, SecretRequest } from "./areas/asks/types.ts";
import type { Goal, NextActions } from "./areas/next/types.ts";
import type { SettledArea } from "./areas/settled/types.ts";
import type { SuggestArea } from "./areas/suggest/types.ts";

export type { Task, WorkState, UnconfirmedState, Entry, EntryKind } from "./entry-types.ts";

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
  /** The T3 server of this computer, the one `connectLocal` finds. */
  readonly local: boolean;
  readonly phase: "connecting" | "connected" | "reconnecting" | "offline" | "blocked";
  /** The machine refuses this client's access. Only the person may ask for new access: `signInLocal` or `pair`. */
  readonly signIn: boolean;
  /** Another T3 Code answers at its address, mostly the same machine set up anew. It needs new access like one that refuses. */
  readonly replaced?: boolean;
  /** One plain sentence for the person when something is wrong, with what they can do. */
  readonly problem: string | null;
  /** What may be the reason that it does not answer, in plain words. null when nothing failed or `problem` says it all. */
  readonly silence?: string | null;
  /** Not connected, although something at its address does answer. */
  readonly answers?: boolean;
  /** When the next try to connect starts. null while none is planned. */
  readonly retryAt: number | null;
  /** When the connection was last seen working. null while it is, and when it never was. */
  readonly lastContact: number | null;
  /** Worth saying once per run of the client, but nothing is wrong: this machine's T3 is newer than this client. */
  readonly notice: string | null;
  /**
   * What this client may do there, in T3's words; the server decides again each time. null while it is not known yet, and
   * then nothing should be greyed out. `docs/rights.md` says what needs which.
   */
  readonly rights: ReadonlyArray<AuthEnvironmentScope> | null;
  /** Where its T3 opens in a browser on this computer. `webPage` makes the address of a page of it. */
  readonly web?: string | null;
}

export interface Project {
  readonly environmentId: EnvironmentId;
  readonly id: ProjectId;
  readonly title: string;
  readonly path: string;
  /** The machine's Scratch project, for threads that belong to no project. */
  readonly scratch: boolean;
  readonly pinned: boolean;
  /** Only in lists that ask for it. */
  readonly archived: boolean;
  /** Threads in the lists of T3, settled and snoozed ones too. */
  readonly threads: number;
  /** null when T3 does not say: it only knows repositories with a remote by itself. `branches` finds out. */
  readonly repository: boolean | null;
}

/** One row of the thread list, already resolved with T3's own status rules and order. */
export interface ThreadRow extends ManagedRow {
  readonly ref: ThreadRef;
  readonly key: string;
  readonly title: string;
  readonly projectId: ProjectId;
  readonly projectTitle: string;
  readonly hostLabel: string;
  readonly status: ThreadListStatus;
  /**
   * Stopped with a message still in the queue: it stays there until somebody goes on. Only said when it is
   * certain. A queue held after a failure or by a server before `handoffBlocked` is not known from the list.
   */
  readonly paused: boolean;
  /**
   * A restart of its T3 ended the last turn, and nothing went on by itself. A new message ends this, and so does removing one
   * that waited, because the list only knows the last turn.
   */
  readonly cutOff: boolean;
  /** Its first message still waits on this computer, so its machine knows nothing of it. `failed` when that refused it. */
  readonly unsent: boolean;
  /** A message for it waits on this computer. */
  readonly waitsHere?: boolean;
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
  /** The path of its own worktree. null in the folder of the project. */
  readonly worktree: string | null;
  readonly forkedFrom: ThreadRef | null;
  /** What its next turn runs with. */
  readonly model: ModelSelection;
  readonly modelLabel: string;
  readonly createdAt: number;
  /** The one T3's apps show in the row: an open one before a finished one, else the newest. As the machine last heard of it. */
  readonly pullRequest: {
    readonly number: number;
    readonly state: "open" | "draft" | "merged" | "closed";
  } | null;
  /** T3's activity time: the last message or run. A rename does not move it. */
  readonly updatedAt: number;
  /** When the person last wrote there or opened it. 0 when they never did. */
  readonly usedAt: number;
  /** Set while working: when the current run started. */
  readonly runningSince: number | null;
}

export interface Overview {
  /** Something that stops the whole client, such as an unreadable file of saved machines. */
  readonly problem: string | null;
  /** `live` once every machine that answers has told its threads. One that is away does not count. */
  readonly freshness: Freshness;
  readonly hosts: ReadonlyArray<Host>;
  readonly projects: ReadonlyArray<Project>;
  /** In T3's order across projects: pinned, then active, then the rest. */
  readonly threads: ReadonlyArray<ThreadRow>;
}

export type Request =
  | SecretRequest
  | FeedbackRequest
  | {
      readonly kind: "approval";
      readonly id: RuntimeRequestId;
      /** When the agent asked. Always there from T3; only a request made up for a test may lack it. */
      readonly createdAt?: number;
      /** For "file-change" `proposedChange` knows more than the paths in `detail`, for some agents. */
      readonly about?: ProviderRequestKind;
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
      readonly createdAt?: number;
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
        /** How many must and may be chosen of `multiple`, for `choiceRule`. */
        readonly least?: number;
        readonly most?: number;
        /** Of `multiple`: sending it with nothing chosen answers "none of these". */
        readonly mayBeNone?: boolean;
        readonly freeText: boolean;
        readonly required: boolean;
      }>;
    };

/** The answer to one question. Text wins over selected options, as in the other clients. */
export interface Answer {
  readonly selected: ReadonlyArray<string>;
  readonly text: string;
  readonly attachments?: ReadonlyArray<Attachment>;
}

/** A file or image on its way into a message, copied when it was added. */
export interface Attachment {
  readonly id: string;
  readonly type: "image" | "file";
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  /** Of a picture whose size could be read. Left out for files of sent messages. */
  readonly pixels?: { readonly width: number; readonly height: number } | null;
  /** Only in a draft: how many letters of its text stand before it. -1: taken out, and only undo can bring it back. */
  readonly at?: number;
}
export type AttachmentSource = (
  | { readonly path: string }
  | { readonly name: string; readonly bytes: Uint8Array }
) & {
  /** The longest side in pixels. A larger PNG becomes that small; other kinds of pictures stay as they are. */
  readonly largest?: number;
};

/** What is typed into a box but not sent, kept on this machine and restored after a crash. */
export interface Draft extends Signal<string> {
  set(text: string): void;
  readonly attachments: Signal<ReadonlyArray<Attachment>>;
  /** How the files get to the thread's machine. They start when they are added. */
  readonly uploads: Signal<UploadStates>;
  retryUpload(id: string): void;
  attach(source: AttachmentSource): Promise<Result>;
  detach(id: string): void;
  /** Where the files stand in the text, so that they come back there. */
  stand(places: ReadonlyMap<string, number>): void;
  /** Files of another box go here instead, also to another machine. They are uploaded there anew. */
  takeFiles(from: Draft, ids: ReadonlySet<string>): void;
  /** Files of a message that did not get through come back. The message keeps its own copies. */
  putBack(files: ReadonlyArray<Attachment>): void;
  /** While nothing stands here: brings what another window had written that has ended since. */
  takeOver(): void;
}

export interface ChildRequest {
  readonly ref: ThreadRef;
  readonly name: string;
  /** `secret` for what only the person may answer, such as a password or a link to another machine. */
  readonly kind: "approval" | "question" | "secret";
}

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
  /** Messages of a guest that wait for the person. They come after `requests`: the agent goes first. */
  readonly guests?: ReadonlyArray<GuestRequest>;
  /** A link for a guest, also one that has run out. */
  readonly share?: GuestShare | null;
  /**
   * Subagents and side chats of this thread, at any depth, that wait for the person. They are loaded ahead, so `open`
   * of one shows its requests at once.
   */
  readonly childRequests: ReadonlyArray<ChildRequest>;
  /** After Stop the queue waits until the person resumes it. */
  readonly queuePaused: boolean;
  /** Set after a stop or a usage limit: what `resume` goes on with, the interrupted turn or only the queue. */
  readonly resumable: "turn" | "queue" | null;
  /** What goes on in the background after the turn ended, such as a dev server. `interrupt` stops it. */
  readonly background: ReadonlyArray<BackgroundWork>;
  /** What was linked to it by T3, the agent or the person, with what T3 last heard of it. */
  readonly pullRequests: ReadonlyArray<LinkedPullRequest>;
  readonly issues: ReadonlyArray<LinkedIssue>;
  /** The thread this one belongs to. null for one of its own. */
  readonly parent: ParentThread | null;
  readonly setup: Setup | null;
  /** The last turn failed, and `retryTurn` can send its message again. */
  readonly canRetryTurn: boolean;
  /** What the agent expects to be asked next, for an empty box. */
  readonly suggestedPrompt: string | null;
  /** What the agent works towards over several turns. It is set by sending `/goal …`. */
  readonly goal: Goal | null;
  /** The agent asks to link a machine or to move this thread to one. `answerOffer` answers. */
  readonly offers: ReadonlyArray<Offer>;
  /** Set while the thread moves to another machine and after that. A thread that moved takes no messages here. */
  readonly handOff: HandOff | null;
  /** Where `mergeBack` can bring this fork right now. null for other threads and while it works. */
  readonly mergeTarget: ThreadRef | null;
  /** A fork was brought back, and the next message here tells the agent about it. */
  readonly mergeWaiting: boolean;
  /** What `send` accepts right now. Idle threads only take `send`. */
  readonly deliveries: ReadonlyArray<Delivery>;
  /** Whether `send` takes `fresh`: the machine knows it and there is something to leave behind. */
  readonly canStartFresh: boolean;
  /** Messages with which the agent began anew. It knows nothing of what stands above the last one. */
  readonly freshStarts: ReadonlyArray<MessageId>;
  readonly settings: ThreadSettings;
  readonly contextUsedPercent: number | null;
  /** This thread in the web app its machine serves. null while the machine's address is unknown. */
  readonly webUrl: string | null;
}

export interface BackgroundWork {
  readonly id: string;
  readonly label: string;
  /** Only the person can finish it, for example by signing in somewhere. */
  readonly needsYou: boolean;
  readonly thread: ThreadRef | null;
}

export interface ParentThread {
  readonly ref: ThreadRef;
  readonly title: string;
  readonly kind: "side chat" | "subagent";
  /** The provider's own subagent: it can be read and stopped, but takes no messages. */
  readonly readOnly: boolean;
}

export interface NewThreadDefaults {
  readonly runtimeMode: RuntimeMode;
  readonly runtimeModeFrom: "project" | "machine";
  readonly workspace: "project" | "worktree";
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
    /** What it is when nobody chose. */
    readonly usual?: string | boolean | null;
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

export interface ThreadHandle
  extends
    Signal<OpenThread>,
    HistoryActions,
    LinkActions,
    SetupActions,
    AskActions,
    SecretActions,
    GuestActions,
    NextActions {
  /**
   * The person sees the thread and this much of it is drawn: pass the drawn state's `upTo`, after every draw. Results
   * up to there are no longer new. What arrived since then stays unread.
   */
  seen(upTo: number): void;
  /** The thread is no longer on screen, or the terminal lost the focus. */
  hidden(): void;
  /** Opens or closes a `fold`, `work` or `subagents` entry. */
  toggle(key: string): void;
  /**
   * Whether short words of the agent about subagents and pull requests go into the `fold` of their turn once a newer answer
   * replaced them. Off until somebody turns it on, as in T3's apps. `toggle` of that fold shows them.
   */
  foldUpdates(on: boolean): void;
  /** Puts older entries in front. The entries already there keep their keys. Fails after some 5,000
   * entries. */
  loadEarlier(): Promise<Result>;
  /** Images a tool call opened or brought back. Empty when there are none. */
  images(key: string): Promise<ToolImages>;
  /** Full text of an entry, an edit as a patch. null when there is none or it cannot be read now. */
  detail(key: string): Promise<string | null>;
  /**
   * What an approval about "file-change" would change, as a patch. A null patch means that T3 does not know it: Claude
   * hands T3 the new text only after the change, so until then there are just the paths. Codex says it while it asks.
   */
  proposedChange(
    requestId: string,
  ): Promise<{ readonly ok: true; readonly patch: string | null } | Failure>;
  /**
   * Takes the draft's attachments along. Storing the message and removing the draft is one step on disk. With `fresh` the
   * agent begins anew and sees nothing of what was said before, which stays in the thread. While it works, T3 lets such a
   * message wait for the end of the turn, whatever `delivery` says.
   */
  send(
    text: string,
    delivery: Delivery,
    options?: { readonly fresh: boolean },
  ): Promise<SendResult>;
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
  /**
   * `attachments` is what the message has afterwards: some of the entry's own and new ones, see `queuedBox`. Left out,
   * they stay as they are.
   */
  editQueued(id: string, text: string, attachments?: ReadonlyArray<Attachment>): Promise<Result>;
  /** Files for the answer to a question. They go into `Answer.attachments`, and the box is empty after the answer. */
  answerBox(id: RuntimeRequestId, questionId: string): Draft;
  /** What was already answered of its requests, as `areas/asks/half-answered.ts` writes it. */
  formBox(): Draft;
  /** A box of its own for editing a queued message, so that the draft of the thread is left alone. It starts empty. */
  queuedBox(id: string): Draft;
  /** Queued messages, also those that have started, with something in their box. */
  editsLeft(): ReadonlyArray<string>;
  /** Empties that box, but keeps text and files until the end of the program, so that `bringEdit` can put them back. */
  leaveEdit(id: string): void;
  bringEdit(id: string): void;
  /** Text and files of that box become the draft of the thread, and the draft goes into that box. */
  takeEdit(id: string): void;
  cancelQueued(id: string): Promise<Result>;
  /** Steers the running turn with it, or starts it when nothing runs. */
  sendQueuedNow(id: string): Promise<Result>;
  /** Puts it before another queued message, or last. */
  moveQueued(id: string, before: string | null): Promise<Result>;
  /** Starts the waiting queue and leaves the interrupted turn as it is. */
  resumeQueue(): Promise<Result>;
  /** Goes on with what `resumable` names; the queue follows. */
  resume(): Promise<Result>;
  readonly models: Signal<ReadonlyArray<ModelChoice>>;
  setModel(selection: ModelSelection): Promise<Result>;
  setRuntimeMode(mode: RuntimeMode): Promise<Result>;
  setInteractionMode(mode: ProviderInteractionMode): Promise<Result>;
  readonly draft: Draft;
  close(): void;
}

export interface SnoozeChoice {
  /** "In 1 hour", "This evening", "Next week". */
  readonly label: string;
  /** The clock time, with the day when the label does not say it. Empty for "Indefinitely". */
  readonly when: string;
  readonly until: number;
}

/** Each area has its own folder under `areas` with its types, its live part and its part of the fake. */
export interface T3Client
  extends
    SettledArea,
    SearchArea,
    SuggestArea,
    DiffArea,
    ProjectArea,
    FileArea,
    GitArea,
    TerminalArea,
    AgentArea,
    AttachmentArea,
    StashArea,
    LineArea,
    PromptArea,
    CloneArea,
    SettingsArea,
    MachinesArea,
    KnownArea,
    LinkArea,
    ManageArea,
    ScheduleArea,
    AccessArea,
    ForwardArea,
    DiagnosticsArea,
    StorageArea,
    PreviewArea,
    PlacementArea,
    LinkedArea,
    GuestArea,
    DeviceArea,
    WorkflowArea,
    WorkflowAboutArea,
    GuideArea,
    GroupArea,
    ScriptArea,
    ToolArea,
    SecretArea,
    AgentSettingsArea,
    ServiceArea,
    PriceArea,
    ForgeArea,
    VoiceArea,
    AcpArea,
    TrackerArea,
    EarlierArea,
    WorkflowDefinitionArea,
    ProvidersArea,
    UsageArea,
    YearArea,
    RepositoryArea,
    WorktreeArea,
    PullRequestArea,
    IssueArea {
  /** Available at once from the cache on disk, before any connection. */
  readonly overview: Signal<Overview>;
  open(ref: ThreadRef): ThreadHandle;
  /**
   * Whether somebody looks at the terminal. Until told, T3 takes it that somebody does. While nobody does, the machines
   * leave off what they only do for a person: fetching to see how branches stand, limits, pull requests, dev servers.
   */
  attend(active: boolean): Promise<void>;
  /** Whether somebody can see this window, as far as the terminal tells. If not, open threads change less often. */
  watched(isWatched: boolean): Promise<void>;
  /**
   * Drafts of a machine, which `forget` deletes, also those of other windows. By the title of their thread, or by their
   * first line when the thread is not listed, as for a machine that is switched off.
   */
  draftsOf(environmentId: EnvironmentId): {
    readonly count: number;
    readonly titles: ReadonlyArray<string>;
  };
  /** A page of that machine's T3 for the browser: "/settings/devices", "/wrapped". null while its address is unknown. */
  webPage(environmentId: EnvironmentId, path: string): string | null;
  startThread(input: {
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
    readonly text: string;
    readonly model: ModelSelection | null;
    readonly workspace: Workspace;
    /** Left out: the project's setting. */
    readonly runtimeMode?: RuntimeMode;
    /** Left out: `default`. */
    readonly interactionMode?: ProviderInteractionMode;
    /** Left out: those of the draft. Two messages cannot share a file, so each needs its own from `copyFiles`. */
    readonly attachments?: ReadonlyArray<Attachment>;
  }): Promise<
    | (SendResult & { readonly ok: true; readonly ref: ThreadRef })
    /** `listed`: T3 refused it, and until `takeBackStarts` it waits in the list as this thread. */
    | (Failure & { readonly listed?: ThreadRef })
  >;
  /**
   * What came of one message whose starts were all refused goes together, in one step on the disk: true when text and
   * files are in the box of this project again and no thread is left in the list. Otherwise one of them stays there,
   * as it also does with null, or when something else is in that box.
   */
  takeBackStarts(
    refs: ReadonlyArray<ThreadRef>,
    into: { readonly environmentId: EnvironmentId; readonly projectId: ProjectId } | null,
  ): boolean;
  settle(ref: ThreadRef, settled: boolean): Promise<Result>;
  /** Puts a thread that was settled here back exactly where it was: its place, its pin and its snooze. */
  undoSettle(ref: ThreadRef): Promise<Result>;
  /** Until a time in milliseconds, or null to wake it now. */
  snooze(ref: ThreadRef, until: number | null): Promise<Result>;
  /** The times set in T3's settings on this machine, soonest first, then "Indefinitely". */
  snoozeChoices(environmentId: EnvironmentId): Promise<ReadonlyArray<SnoozeChoice>>;
  markUnread(ref: ThreadRef): Promise<Result>;
  /** Clears "unread", "failed" and "woke" without opening the thread. */
  markRead(ref: ThreadRef): Promise<Result>;
  rename(ref: ThreadRef, title: string): Promise<Result>;
  modelsFor(environmentId: EnvironmentId, projectId: ProjectId): Signal<ReadonlyArray<ModelChoice>>;
  /** What `startThread` takes when these are left out. null until the machine's settings are here; do not start before. */
  newThreadDefaults(
    environmentId: EnvironmentId,
    projectId: ProjectId,
  ): Signal<NewThreadDefaults | null>;
  /** The box for a new thread in this project. `startThread` takes its attachments when the text is the draft's. */
  newDraft(environmentId: EnvironmentId, projectId: ProjectId): Draft;
  /** Those that hold something, the newest first. `isElsewhere`: in another window that still runs. */
  newDrafts(): ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
    readonly text: string;
    readonly files: number;
    readonly isElsewhere: boolean;
  }>;
  /** The same files once more, for a second message. */
  copyFiles(files: ReadonlyArray<Attachment>): ReadonlyArray<Attachment>;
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
