/** How a machine's T3 is doing: its load, what failed, what was slow, and the processes it started. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Result, Signal } from "../../types.ts";

export interface DiagnosticsProcess {
  readonly pid: number;
  /** Goes into `signal` with the pid, so that a reused pid never hits another program. */
  readonly startedAt: number;
  readonly name: string;
  readonly command: string;
  /** 0 for what T3 started itself. Rows come parent first. */
  readonly depth: number;
  /** Share of one CPU, so it can be above 1. */
  readonly cpu: number;
  /** Bytes. */
  readonly memory: number;
  /** Whether this client may stop processes on this machine. */
  readonly canSignal: boolean;
}

export interface DiagnosticsState {
  readonly loading: boolean;
  readonly problem: string | null;
  readonly readAt: number | null;
  readonly load: {
    /** 0 to 1, of the whole machine. null until it was measured twice. */
    readonly cpu: number | null;
    readonly cpus: number;
    readonly memoryUsed: number;
    readonly memoryTotal: number;
  } | null;
  /** Why something could not be measured, in a sentence. That is no fault of the machine. */
  readonly unmeasured: { readonly load: string | null; readonly processes: string | null };
  /** What failed most often. The steps one failure went through are one of them. */
  readonly failures: ReadonlyArray<{
    readonly id: string;
    /** T3's own names of the steps that failed. */
    readonly name: string;
    readonly cause: string;
    readonly count: number;
    readonly lastAt: number;
  }>;
  /** Newest first. */
  readonly warnings: ReadonlyArray<{
    readonly id: string;
    /** "warning" or "error". */
    readonly level: string;
    readonly message: string;
    /** The last time. */
    readonly at: number;
    readonly count: number;
  }>;
  readonly slowest: ReadonlyArray<{
    readonly name: string;
    readonly ms: number;
    readonly at: number;
  }>;
  readonly processes: ReadonlyArray<DiagnosticsProcess>;
  /**
   * All of it as text for a bug report. The home folder is written as "~", and commands stand only with the name of
   * their program, because arguments and causes can hold secrets.
   */
  readonly report: string;
}

/** Load and processes stay current while it is open. Failures, warnings and slow work are read on `refresh`. */
export interface Diagnostics extends Signal<DiagnosticsState> {
  readonly refresh: () => Promise<Result>;
  /** `interrupt` asks it to end, `kill` ends it at once. An agent that is stopped this way loses its turn. */
  readonly signal: (pid: number, startedAt: number, how: "interrupt" | "kill") => Promise<Result>;
  readonly close: () => void;
}

export interface DiagnosticsArea {
  readonly diagnostics: (environmentId: EnvironmentId) => Diagnostics;
}
