/** What somebody did with T3 Code in a year, on all machines together. */
import type { WrappedReport } from "@t3tools/shared/wrappedReport";
import type { Signal } from "../../types.ts";

export interface YearState {
  /** Nothing can be shown before the machines have answered. */
  readonly loading: boolean;
  readonly report: WrappedReport | null;
  /** Machines that are not in it, and why. `loading` ones may still come. */
  readonly missing: ReadonlyArray<{ readonly machine: string; readonly why: string }>;
  /** Agents whose spending beside T3 Code nobody has allowed to be counted yet. */
  readonly unasked: number;
}

export interface Year extends Signal<YearState> {
  readonly close: () => void;
}

export interface YearArea {
  readonly year: () => Year;
}

/** With fewer messages than this T3 tells no story. */
export const LEAST_MESSAGES = 20;
