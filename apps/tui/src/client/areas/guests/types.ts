/** A link that lets one person without an account watch a thread and write to it, if its owner lets each message through. */
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { Attachment, Failure, Result, ThreadRef } from "../../types.ts";

/** A guest wrote something. The agent sees nothing of it before `sendGuest`. Oldest first. */
export interface GuestRequest {
  readonly kind: "guest";
  readonly id: RuntimeRequestId;
  readonly createdAt: number;
  /** As the guest calls themselves. Nobody checked it. */
  readonly name: string;
  /** Whole. It comes from a stranger: show it as text. */
  readonly text: string;
  readonly attachments: ReadonlyArray<Attachment>;
  readonly blocked: string | null;
}

export interface GuestShare {
  readonly id: string;
  /** It can lie in the past: an expired link stays on the thread until sharing is stopped. null: T3 does not say. */
  readonly expiresAt: number | null;
  /** Who opened the link. A link works for one guest only. */
  readonly guest: string | null;
}

/** Part of `ThreadHandle`. */
export interface GuestActions {
  /** Sends the guest's words with their name, behind what the agent does now. */
  sendGuest(id: string): Promise<Result>;
  /** Deletes the message with its files. */
  dismissGuest(id: string): Promise<Result>;
}

export type SharingCheck =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly message: string;
      /** What would help: a setting of the machine, T3 Connect there, more access, or an answer to the guest. */
      readonly missing: "setting" | "connect" | "permission" | "waiting messages" | null;
    };

export interface SharedThreads {
  /** Newest link first. */
  readonly shares: ReadonlyArray<{
    readonly ref: ThreadRef;
    readonly shareId: string;
    readonly title: string;
    readonly hostLabel: string;
    readonly guest: string | null;
    readonly expiresAt: number | null;
  }>;
  /** Connected machines that could not say, also because their T3 is too old. */
  readonly problems: ReadonlyArray<{ readonly hostLabel: string; readonly message: string }>;
}

export interface GuestArea {
  readonly canShare: (ref: ThreadRef) => Promise<SharingCheck>;
  /**
   * Makes a link, which works for one guest and 24 hours. It ends an older link of this thread at once, also for a guest
   * who has it open. Whoever has the address can read the whole thread: it comes only from here, and this client keeps
   * it nowhere.
   */
  readonly shareThread: (
    ref: ThreadRef,
  ) => Promise<{ readonly ok: true; readonly url: string; readonly expiresAt: number } | Failure>;
  /** Ends this link and no newer one. */
  readonly stopSharing: (ref: ThreadRef, shareId: string) => Promise<Result>;
  readonly sharedThreads: () => Promise<SharedThreads>;
}
