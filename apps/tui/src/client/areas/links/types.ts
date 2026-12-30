/** Machines whose agents may work on each other, and threads that move between them. */
import type { AuthMcpClientAccess } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Failure, Result, Signal, ThreadRef } from "../../types.ts";

/** What agents here may do there: only read, or work with these permissions. */
export type LinkAccess = AuthMcpClientAccess;

export interface MachineLink {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly access: LinkAccess;
  readonly state: "works" | "silent" | "failing" | "expired";
  /** "Not answering right now.", "Expires in 3 days." null when there is nothing to say. */
  readonly note: string | null;
  readonly addresses: ReadonlyArray<string>;
  readonly expiresAt: number;
}

/** A machine of this client that could be linked. */
export interface LinkChoice {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly linked: boolean;
  /** Links with one press. Otherwise `why` says what to do, such as pasting a code from there. */
  readonly ready: boolean;
  readonly why: string | null;
}

export interface LinksState {
  readonly loading: boolean;
  readonly problem: string | null;
  /** Why this machine has no links to show at all. */
  readonly unavailable: string | null;
  readonly links: ReadonlyArray<MachineLink>;
  readonly choices: ReadonlyArray<LinkChoice>;
}

/** A machine of this client, or an address with a code that `t3 pair` printed there. The code is used once and not kept. */
export type LinkTarget =
  | { readonly environmentId: EnvironmentId }
  | { readonly address: string; readonly code: string };

export interface MachineLinks extends Signal<LinksState> {
  /** One direction only: agents here work there. Linking again renews a link and changes its access. */
  readonly link: (target: LinkTarget, access: LinkAccess) => Promise<Result>;
  readonly unlink: (environmentId: EnvironmentId) => Promise<Result>;
  readonly refresh: () => void;
  readonly close: () => void;
}

export interface HandOffTarget {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  /** Why the thread cannot go there. */
  readonly blocked: string | null;
  /**
   * T3 cannot tell which project there is the same: one of these has to go into `handOff`. Empty when none is known:
   * add the project on that machine first.
   */
  readonly projects: ReadonlyArray<{
    readonly id: ProjectId;
    readonly title: string;
    readonly path: string;
  }> | null;
}

/** Where a move of the thread stands. */
export interface HandOff {
  /**
   * `waiting` for the end of the turn; a message sent meanwhile keeps the thread. `moved` leaves this copy read-only.
   * `limited` on the machine it came to: its agent may not do everything until `takeOver`.
   */
  readonly state: "waiting" | "moving" | "moved" | "failed" | "limited";
  readonly machine: string;
  /** The thread over there, once it moved. */
  readonly ref: ThreadRef | null;
  readonly problem: string | null;
}

/** An agent asks for something between machines. Shown in the conversation, answered by `answerOffer`. */
export type Offer =
  | {
      readonly kind: "link";
      readonly id: string;
      readonly reason: string;
      /** The address the agent named. Then only a code from there can link it. */
      readonly address: string | null;
      /** The machine to begin with, if one fits. */
      readonly suggested: EnvironmentId | null;
      readonly access: LinkAccess;
    }
  | {
      readonly kind: "move";
      readonly id: string;
      readonly suggested: EnvironmentId | null;
      /** What the agent goes on with over there. */
      readonly prompt: string | null;
    };

export type OfferAnswer =
  | { readonly type: "link"; readonly target: LinkTarget; readonly access: LinkAccess }
  | {
      readonly type: "move";
      readonly environmentId: EnvironmentId;
      readonly projectId?: ProjectId | undefined;
    }
  | { readonly type: "decline" };

export interface LinkArea {
  /** The links of one machine to others. */
  readonly machineLinks: (environmentId: EnvironmentId) => MachineLinks;
  /** Asks every linked machine, so it can take seconds. */
  readonly handOffTargets: (
    ref: ThreadRef,
  ) => Promise<{ readonly ok: true; readonly targets: ReadonlyArray<HandOffTarget> } | Failure>;
  /**
   * Moves the thread with its conversation and its code, uncommitted changes included. This copy becomes read-only.
   * `OpenThread.handOff` shows how far it is.
   */
  readonly handOff: (
    ref: ThreadRef,
    environmentId: EnvironmentId,
    projectId?: ProjectId,
  ) => Promise<Result>;
  /** Keeps a waiting thread here, or clears a failed move. */
  readonly stopHandOff: (ref: ThreadRef) => Promise<Result>;
  /** Makes a `limited` thread an ordinary one of the machine it came to. */
  readonly takeOver: (ref: ThreadRef) => Promise<Result>;
  readonly answerOffer: (ref: ThreadRef, id: string, answer: OfferAnswer) => Promise<Result>;
}
