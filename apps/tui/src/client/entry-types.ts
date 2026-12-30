/** What stands in a conversation. */
import type { RunId, MessageId, PlanId } from "@t3tools/contracts/baseSchemas";
import type { Setup } from "./areas/setup/types.ts";
import type { Attachment, ThreadRef } from "./types.ts";

export interface Task {
  readonly id: string;
  readonly text: string;
  readonly status: "pending" | "running" | "completed";
}

/** How a piece of work stands. `idle` is a subagent that waits for more to do. */
export type WorkState = "running" | "done" | "failed" | "declined" | "stopped" | "idle";

/**
 * `waiting` never left this machine. `uncertain` may have arrived: it left and no answer came, so it goes out again under
 * the same number, which T3 takes only once.
 */
export type UnconfirmedState = "sending" | "waiting" | "uncertain" | "refused";

interface EntryBase {
  /** Unique within the thread and the same for as long as it is open. A view can hold its place by it. */
  readonly key: string;
  /** Another number whenever anything in the entry changed. Lines can be kept by key, revision and width. */
  readonly revision: number;
  readonly at: number;
  /** The turn it belongs to. */
  readonly runId: RunId | null;
}

/** Something Codex keeps to make more of, such as the form of a letter. */
export interface SavedTemplate {
  readonly name: string;
  /** "Document template" */
  readonly what: string;
  /** Begins a message that uses it. The person goes on from there; it ends with "about…". */
  readonly prompt: string;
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
        /** Markdown, complete. While `streaming` it grows, but for what Codex writes in a form of its own. */
        readonly text: string;
        readonly streaming: boolean;
        readonly steered: boolean;
        readonly attachments: ReadonlyArray<Attachment>;
        /** The thread the message came from. */
        readonly thread: ThreadRef | null;
        /** Set when it tells of some. The text names them, too. */
        readonly templates?: ReadonlyArray<SavedTemplate>;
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
        /** Calls the person did not allow, and calls that were stopped. Counted when the work is over, 0 until then. */
        readonly declined: number;
        readonly stopped: number;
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
        /** Path of an image it opened. `images(key)` fetches it. */
        readonly image?: string;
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
    /** The worktree of a new thread is made ready. */
    | ({ readonly kind: "setup" } & Setup)
    /** Waits for the running turn to end. `key` is what the queue actions take. */
    | {
        readonly kind: "queued";
        readonly text: string;
        readonly attachments: ReadonlyArray<Attachment>;
      }
    /** Sent from here and not confirmed yet. `key` is what `retryUnconfirmed` and `discardUnconfirmed` take. */
    | {
        readonly kind: "unconfirmed";
        readonly text: string;
        readonly attachments: ReadonlyArray<Attachment>;
        readonly state: UnconfirmedState;
        /** Set when the server refused it. */
        readonly problem: string | null;
      }
    /** Something T3 shows in the browser and this client does not draw yet. */
    | { readonly kind: "elsewhere"; readonly what: string; readonly label: string }
  );
export type EntryKind = Entry["kind"];
