import type { MessageId, PlanId } from "@t3tools/contracts/baseSchemas";
import type { Failure, Result, SendResult, ThreadRef } from "../../types.ts";

/** Working with what is already in a thread. Part of `ThreadHandle`. */
export interface HistoryActions {
  /** Loads older entries until this message is in the feed. */
  reveal(messageId: MessageId): Promise<Result>;
  /**
   * Whether the thread can go back to before this message of the person, and whether its files can go back too. null
   * when it cannot: the agent does not support it, or T3 has no snapshot from then. Files only go back in a thread with
   * its own worktree.
   */
  canRewind(messageId: MessageId): { readonly files: boolean } | null;
  /**
   * Goes back to before this message and puts its text and attachments into the draft. Everything after it leaves the
   * thread. An existing draft must be empty, so nothing typed gets lost.
   */
  rewind(messageId: MessageId, options: { readonly files: boolean }): Promise<Result>;
  /** Tells the agent to carry out a finished plan, here or in a new thread that starts with it. */
  implementPlan(
    planId: PlanId,
    where: "here" | "new thread",
  ): Promise<(SendResult & { readonly ok: true; readonly ref: ThreadRef }) | Failure>;
  /** Address of this thread in the web app its machine serves. null while the machine's address is unknown. */
  webUrl(): string | null;
}
