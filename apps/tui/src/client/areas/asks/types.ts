import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { Result } from "../../types.ts";

/**
 * The agent needs something nobody may read along, such as a password. What is typed goes to T3 at once and nowhere
 * else: not to the disk of this machine, not into the conversation, and never into an error.
 */
export interface SecretRequest {
  readonly kind: "secret";
  readonly id: RuntimeRequestId;
  readonly createdAt?: number;
  readonly label: string;
  readonly reason: string;
  /** Where one gets it. */
  readonly url: string | null;
  /** What becomes of it, such as "Kept out of chat, in a private file this agent's commands can read for 24 hours". */
  readonly note: string;
  readonly blocked: string | null;
  readonly fields: ReadonlyArray<{
    /** The key for `answerSecret`. Empty for a request of one value. */
    readonly name: string;
    readonly label: string;
    readonly placeholder: string | null;
    /** Only dots on the screen. */
    readonly secret: boolean;
    readonly optional: boolean;
  }>;
}

/** The agent wants to report a problem to the makers of T3. Nothing goes there without the person. */
export interface FeedbackRequest {
  readonly kind: "feedback";
  readonly id: RuntimeRequestId;
  readonly createdAt?: number;
  readonly title: string;
  /** Exactly what `send` sends. */
  readonly text: string;
  /** Exactly what `send with conversation` sends. null when that is not offered. */
  readonly conversation: string | null;
  readonly blocked: string | null;
}

/** Part of `ThreadHandle`. */
export interface AskActions {
  answerSecret(id: string, values: Readonly<Record<string, string>>): Promise<Result>;
  declineSecret(id: string): Promise<Result>;
  answerFeedback(
    id: string,
    answer: "send" | "send with conversation" | "decline",
  ): Promise<Result>;
}
