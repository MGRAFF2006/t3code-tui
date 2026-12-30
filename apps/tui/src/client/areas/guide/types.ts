/** A tour through a pull request, written by an agent: stops in reading order, with what only a person can judge. */
import type { Failure, Result, Signal } from "../../types.ts";
import type { PullRequestRef } from "../pulls/types.ts";

export interface GuideExcerpt {
  readonly path: string;
  /** `old` shows removed code, numbered as in the base branch. */
  readonly side: "new" | "old";
  readonly start: number;
  readonly end: number;
  readonly caption: string;
}

export interface GuideNote {
  /** A, B, C … as it stands beside the line and in the list. */
  readonly mark: string;
  readonly path: string;
  readonly line: number;
  readonly title: string;
  /** Markdown. */
  readonly text: string;
}

export interface GuideStop {
  readonly title: string;
  /** Markdown. */
  readonly summary: string;
  /** Why this stop needs a person. */
  readonly attention: {
    readonly kind: "tradeoff" | "contract" | "product" | "risk" | "accessibility";
    readonly note: string;
  } | null;
  readonly excerpts: ReadonlyArray<GuideExcerpt>;
  readonly files: ReadonlyArray<{ readonly path: string; readonly note: string | null }>;
  readonly notes: ReadonlyArray<GuideNote>;
  /** Questions to put to an agent; `aboutStop` makes a message of one. */
  readonly questions: ReadonlyArray<string>;
}

export interface Guide {
  /** The commit it was written for. A new guide has another `at`. */
  readonly headSha: string;
  readonly at: number;
  readonly modelLabel: string;
  /** Someone pushed since. */
  readonly stale: boolean;
  readonly stops: ReadonlyArray<GuideStop>;
}

export interface ReviewGuideState {
  readonly loading: boolean;
  readonly problem: string | null;
  /** Why this machine writes none, if so: they are off until someone turns them on in the settings. */
  readonly unavailable: string | null;
  /** The last one stays while a new one is written. */
  readonly guide: Guide | null;
  /** Since when an agent writes one; null when none does. Takes minutes and goes on when this is closed. */
  readonly writingSince: number | null;
  /** Why the last try for this commit gave none. */
  readonly failed: string | null;
  /** When that was. Another try that fails the same way has another time. */
  readonly failedAt: number | null;
  readonly canWrite: boolean;
  /** The model that would write the next one. null: not known, or its agent is not ready and T3 takes another one. */
  readonly writer: string | null;
  /** Why none can be written now although they are on: no agent is ready that could. */
  readonly noWriter: string | null;
}

export interface ReviewGuide extends Signal<ReviewGuideState> {
  /** Starts an agent on it. One that already runs for this commit goes on. */
  write(): Promise<Result>;
  /** The lines of an excerpt as a unified patch, by its place in the guide. */
  excerpt(
    stop: number,
    excerpt: number,
  ): Promise<{ readonly ok: true; readonly text: string } | Failure>;
  refresh(): void;
  close(): void;
}

export interface GuideArea {
  reviewGuide(ref: PullRequestRef): ReviewGuide;
}
