/** The conversation page as the shell sees it, and what its parts share. What it owes the shell is in ../README.md. */
import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type { Host, ThreadHandle, ThreadRef, ThreadRow } from "../../client/types.ts";
import type { App, Page } from "../types.ts";
import type { KnownAgents } from "./agents.ts";
import type { Box } from "./box.ts";
import type { Child } from "./children.ts";
import type { Find } from "./find.ts";
import type { Item } from "./arrange.ts";
import type { Opens } from "./opens.ts";
import type { Pictures } from "./pictures.ts";
import type { FileWatch } from "./pasted-files.ts";
import type { KeyWatch } from "./pasted-key.ts";
import type { Refused } from "./refused.ts";
import type { QueuedEdit } from "./queued-edit.ts";
import type { Reader } from "./reader.ts";
import type { Requests } from "./request-types.ts";

export interface ConversationOptions {
  /** Opened from a search: show this message, with find already filled in. */
  readonly find?: { readonly text: string; readonly messageId: MessageId | null };
  readonly place?: "beside";
}

/** What can be done with the marked thing. Each is null when it has no such action. */
export interface MarkedActs {
  readonly enter: {
    readonly words: string;
    readonly run: () => void;
    /** It would send something, but this access may not. */
    readonly sends?: boolean;
  } | null;
  readonly edit: {
    readonly words: string;
    readonly name: string;
    /** Why it cannot be done now. */
    readonly blocked: string | null;
    readonly run: () => void;
  } | null;
  readonly remove: {
    readonly words: string;
    readonly name: string;
    /** Why it cannot be done now. */
    readonly blocked: string | null;
    readonly run: () => void;
  } | null;
  readonly copy: { readonly run: () => void } | null;
}

export interface Conversation extends Page {
  readonly thread: () => ThreadRef;
  /** It stays open beside or behind the list. */
  readonly stays: true;
  /** What runs `Enter` and `Ctrl+S` in the box. */
  readonly submit: (how: "enter" | "other") => void;
  /** What they do now, for the hints. */
  readonly submitWords: (how: "enter" | "other") => string;
  readonly canSubmitOther: () => boolean;
  /** The machine is not there, so messages wait. */
  readonly away: () => boolean;
  /** Sends the first message that waits, for Ctrl+K. null when there is none. */
  readonly sendQueued: () => (() => void) | null;
  readonly acts: () => MarkedActs;
  /** What the bar is on. */
  readonly markedItem: () => Item | null;
  readonly desk: Desk;
  /** Opens all calls of the marked turn, or closes them. */
  readonly openAll: { readonly isOpen: () => boolean; readonly run: () => void };
  readonly openInBrowser: () => void;
  /** Hands the text of the box to `$EDITOR`. */
  readonly editOutside: () => void;
}

export type CreateConversation = (
  app: App,
  ref: ThreadRef,
  options: ConversationOptions,
) => Conversation;

export const CONVERSATION_PLACES = {
  read: ["conversation:read", "conversation", "read"],
  request: ["conversation:request", "conversation"],
  write: ["conversation:write", "conversation", "write"],
} as const;
export type Where = keyof typeof CONVERSATION_PLACES;

/** The parts of an open conversation, for the modules that act on several of them. */
export interface Desk {
  readonly app: App;
  readonly ref: ThreadRef;
  readonly handle: ThreadHandle;
  readonly box: Box;
  readonly edit: QueuedEdit;
  readonly reader: Reader;
  readonly requests: Requests;
  readonly opens: Opens;
  readonly find: Find;
  readonly agents: KnownAgents;
  readonly pictures: Pictures;
  readonly refused: Refused;
  /** What was pasted into the box and looks like a key. */
  readonly pastedKey: KeyWatch;
  /** Files of this computer that stand in the box as paths, while the thread is elsewhere. */
  readonly pastedFiles: FileWatch;
  /** The subagent whose request stands above the box. null when the thread itself asks. */
  readonly askedBy: () => Child | null;
  /** A secret is open and the cursor is in the box, where everybody could read it. Enter sends nothing then. */
  readonly holdsBack: () => boolean;
  /** Whether the agent has this command, `/compact`. null while that is not known yet. */
  readonly knows: (command: string) => boolean | null;
  readonly where: () => Where;
  readonly go: (where: Where) => void;
  readonly row: () => ThreadRow | null;
  readonly host: () => Host | null;
  readonly away: () => boolean;
  /** The text was there before the request, so Enter keeps what it meant. */
  readonly begunBefore: () => boolean;
  /** Words typed at a request came into the box by themselves just now, and Enter may still belong to them. */
  readonly justMoved: () => boolean;
  /** When this request came on the screen here. */
  readonly appearedAt: (id: string) => number;
  /** Since when the request waits. */
  readonly askedAt: () => number;
  readonly canGoBack: (entry: { readonly key: string; readonly id: MessageId }) => boolean;
}

/** The thread in front, also while its box has the cursor. null on every other page. */
export const conversationOf = (app: App): Conversation | null => {
  const page = app.page();
  return page.places().includes("conversation") ? (page as Conversation) : null;
};
/** What a page needs for files in its box: an open thread, or the page for a new one. */
export type FileDesk = Pick<Desk, "app" | "host" | "pastedFiles"> & {
  readonly box: Pick<
    Box,
    "line" | "text" | "mode" | "isClosed" | "change" | "attach" | "takesFiles" | "failedUploads"
  >;
  readonly go: (where: "write") => void;
};
export const fileDeskOf = (app: App): FileDesk | null =>
  deskOf(app) ?? (app.page() as { readonly fileDesk?: FileDesk }).fileDesk ?? null;
export const deskOf = (app: App): Desk | null => conversationOf(app)?.desk ?? null;
