/** Ports of another machine on this computer, so that its dev server opens in the browser here. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Failure, Result, Signal } from "../../types.ts";

export interface Forward {
  readonly port: number;
  /** "http://localhost:5173". The same port as there when it is free here. */
  readonly localAddress: string;
  readonly state: "open" | "failing";
  /** Why the last connection did not get through. */
  readonly problem: string | null;
}

/** Listens on the machine right now. T3 only knows what an agent or one of its terminals started. */
export interface ListeningPort {
  readonly port: number;
  /** "vite", as far as the machine knows. */
  readonly program: string | null;
}

export interface ForwardsState {
  /** Why this client cannot forward from here, such as a machine that is this computer. */
  readonly unavailable: string | null;
  readonly forwards: ReadonlyArray<Forward>;
  readonly listening: ReadonlyArray<ListeningPort>;
}

export interface Forwards extends Signal<ForwardsState> {
  /** Every program of this user on this computer can use it, also a page in the browser. It ends with this client. */
  readonly start: (
    port: number,
  ) => Promise<{ readonly ok: true; readonly localAddress: string } | Failure>;
  readonly stop: (port: number) => Promise<Result>;
  /** Stops watching. The forwards stay. */
  readonly close: () => void;
}

export interface ForwardArea {
  readonly forwards: (environmentId: EnvironmentId) => Forwards;
}
