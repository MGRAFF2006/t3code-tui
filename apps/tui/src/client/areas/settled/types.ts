import type { Result, Signal } from "../../types.ts";

export interface OlderSettled {
  /** Settled threads the machines still hold back. They are not in the overview. */
  readonly count: number;
  readonly loading: boolean;
  readonly problem: string | null;
}

/** Servers send only the newest settled threads. The rest comes in pages, into the overview's settled shelf. */
export interface SettledArea {
  readonly older: Signal<OlderSettled>;
  /** About 25 more rows, or another try after a problem. */
  loadOlder(): Promise<Result>;
}
