/** How much of each subscription is left, and what the agents used on the machines. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Result, Signal } from "../../types.ts";

export interface LimitWindow {
  readonly id: string;
  /** "Session", "Weekly", "Opus weekly". */
  readonly label: string;
  /** 0 to 100. */
  readonly used: number;
  readonly left: number;
  readonly resetsAt: string | null;
  /** Faster or slower than the time that passed. Null when that is not known. */
  readonly pace: "ahead" | "on" | "under" | null;
  /** How much would be left at an even pace: a mark on the bar. */
  readonly evenLeft: number | null;
}

/** One account. The same one on several machines is one row. */
export interface AccountLimits {
  readonly id: string;
  /** Empty when only the source knows what it is. */
  readonly driver: string;
  readonly name: string;
  readonly email: string | null;
  readonly plan: string | null;
  readonly machines: ReadonlyArray<string>;
  /** The hub it was read from, if not from the agent itself. */
  readonly source: string | null;
  readonly checkedAt: string;
  readonly windows: ReadonlyArray<LimitWindow>;
  /** Resets saved up on the account. */
  readonly resets: ReadonlyArray<{
    readonly id: string;
    /** "1 reset credit banked". */
    readonly summary: string;
    /** To ask before `useReset`: it cannot be undone. */
    readonly question: string;
    readonly available: number;
  }>;
}

export interface UsageAmount {
  readonly tokens: number;
  /** In US dollars at API prices, not what a subscription costs. Null when no price is known. */
  readonly cost: number | null;
}

export interface UsageRow extends UsageAmount {
  readonly id: string;
  readonly name: string;
  /** Of all tokens, 0 to 1. */
  readonly share: number;
}

export interface UsageDay extends UsageAmount {
  /** A day, or the start of an hour when the period is one day. */
  readonly at: string;
}

/** An agent whose own files T3 Code may only read after a yes. Nothing was read yet. */
export interface UsageQuestion {
  readonly id: string;
  readonly name: string;
  readonly machine: string;
  /** What a yes lets T3 Code read. */
  readonly explanation: string | null;
}

export type UsagePeriod = 1 | 7 | 30 | 90;

export interface UsageState {
  /** Nothing is known yet. A first count can take a minute. */
  readonly loading: boolean;
  /** Numbers are there, and newer ones are on the way. */
  readonly refreshing: boolean;
  readonly days: UsagePeriod;
  /** Known at once, without counting. */
  readonly limits: ReadonlyArray<AccountLimits>;
  /** Why limits are missing, one sentence per agent. */
  readonly limitNotes: ReadonlyArray<string>;
  readonly total: UsageAmount & {
    readonly input: number;
    readonly cached: number;
    readonly cacheWritten: number;
    /** With thinking. */
    readonly output: number;
    readonly thinking: number;
    readonly sessions: number;
    /** Some tokens have no known price, so `cost` is too low. */
    readonly partlyUnpriced: boolean;
  };
  readonly agents: ReadonlyArray<UsageRow>;
  readonly models: ReadonlyArray<UsageRow & { readonly agent: string }>;
  /** Oldest first, with the empty ones. */
  readonly timeline: ReadonlyArray<UsageDay>;
  /** Machines whose numbers are missing, and why. */
  readonly problems: ReadonlyArray<{ readonly machine: string; readonly message: string }>;
  readonly questions: ReadonlyArray<UsageQuestion>;
}

export interface Usage extends Signal<UsageState> {
  /** Another period, in the same view. */
  readonly period: (days: UsagePeriod) => void;
  /** Counts again and reads the limits again. */
  readonly refresh: () => Promise<Result>;
  /** Uses up one saved reset. The answer says what happened. */
  readonly useReset: (
    accountId: string,
    resetId: string,
  ) => Promise<{ readonly ok: true; readonly message: string } | Extract<Result, { ok: false }>>;
  readonly answer: (questionId: string, allow: boolean) => Promise<Result>;
  readonly close: () => void;
}

export interface UsageArea {
  /** Without machines: all of them together. */
  readonly usage: (days: UsagePeriod, environmentIds?: ReadonlyArray<EnvironmentId>) => Usage;
}
