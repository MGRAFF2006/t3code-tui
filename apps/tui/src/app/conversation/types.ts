/** The conversation page as the shell sees it. What it owes the shell is in ../README.md. */
import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type { ThreadRef } from "../../client/types.ts";
import type { App, Page } from "../types.ts";

export interface ConversationOptions {
  /** Opened from a search: show this message, with find already filled in. */
  readonly find?: { readonly text: string; readonly messageId: MessageId | null };
}

export interface Conversation extends Page {
  readonly thread: () => ThreadRef;
  /** It stays open beside or behind the list. */
  readonly stays: true;
  /** What runs `Enter` and `Ctrl+S` in the box. */
  readonly submit: (how: "enter" | "other") => void;
  /** The machine is not there, so messages wait. */
  readonly away: () => boolean;
  /** The box is empty and a message waits, so `Ctrl+S` sends that one. */
  readonly canSendQueued: () => boolean;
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
