/** Who may use a machine: clients that are signed in, and links that let one more in. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { MachineIcon } from "../machines/types.ts";
import type { Failure, Result, Signal } from "../../types.ts";

export interface AccessSession {
  readonly id: string;
  readonly name: string;
  readonly kind: "desktop" | "mobile" | "tablet" | "bot" | "unknown";
  /** "Linux · Firefox", as far as it told. */
  readonly details: string | null;
  readonly connected: boolean;
  /** When it last connected. null when it never did. */
  readonly lastSeen: number | null;
  /** This client. It cannot take its own access away here: `forget` does that. */
  readonly current: boolean;
  /** What it may do, in T3's words such as "terminal:operate". */
  readonly scopes: ReadonlyArray<string>;
  /** Came in through T3 Connect. It can come back unless the machine asks for approval. */
  readonly connect: boolean;
}

export interface AccessLink {
  readonly id: string;
  readonly label: string | null;
  readonly expiresAt: number;
  readonly scopes: ReadonlyArray<string>;
}

/** A device of the T3 Connect account that waits for a yes on this machine. */
export interface AccessRequest {
  readonly id: string;
  readonly name: string;
  /** The device shows the same one. */
  readonly code: string;
}

export interface AccessState {
  readonly loading: boolean;
  /** Why there is nothing to see or change here. */
  readonly unavailable: string | null;
  /** Why no link can be made, although the rest can be seen. */
  readonly noLinks: string | null;
  readonly sessions: ReadonlyArray<AccessSession>;
  /** Links nobody used yet. */
  readonly links: ReadonlyArray<AccessLink>;
  readonly requests: ReadonlyArray<AccessRequest>;
}

export interface PairingLink {
  readonly id: string;
  /**
   * The whole link, once for every address of the machine, the best first. Each holds the code: show it once and do not
   * keep it. It works for one client.
   */
  readonly addresses: ReadonlyArray<{ readonly name: string; readonly url: string }>;
  readonly expiresAt: number;
}

export interface Access extends Signal<AccessState> {
  /** `read` may look at threads, files and terminals. `full` is what the apps get. Never more than this client has. */
  readonly createLink: (options: {
    readonly label?: string;
    readonly access: "read" | "full";
  }) => Promise<{ readonly ok: true; readonly link: PairingLink } | Failure>;
  readonly revokeLink: (id: string) => Promise<Result>;
  readonly revokeSession: (id: string) => Promise<Result>;
  /** All but this client. Comes back with how many there were. */
  readonly revokeOthers: () => Promise<{ readonly ok: true; readonly count: number } | Failure>;
  readonly answerRequest: (id: string, yes: boolean) => Promise<Result>;
  readonly close: () => void;
}

export interface AccessArea {
  readonly access: (environmentId: EnvironmentId) => Access;
  /** The name every client shows for the machine. Empty gives it back its own. */
  readonly renameMachine: (environmentId: EnvironmentId, name: string) => Promise<Result>;
  /** null gives it back what it takes itself for. */
  readonly setMachineIcon: (
    environmentId: EnvironmentId,
    icon: MachineIcon | null,
  ) => Promise<Result>;
}
