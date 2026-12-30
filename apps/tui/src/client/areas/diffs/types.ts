import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { Place } from "../../place.ts";
import type { Failure, Signal, ThreadRef } from "../../types.ts";

/** `repository` is `Repository.folder` of one the thread works in besides its own folder. */
export type DiffSource =
  /** What one turn changed. */
  | { readonly kind: "turn"; readonly runId: RunId }
  /** Everything the thread changed so far. */
  | { readonly kind: "thread" }
  /** What is not committed yet. */
  | { readonly kind: "working"; readonly repository?: string }
  /** The branch against another one, or against the one it came from. */
  | { readonly kind: "branch"; readonly base: string | null; readonly repository?: string }
  | { readonly kind: "commit"; readonly sha: string; readonly repository?: string }
  /** Only from `pullRequestDiff`. */
  | { readonly kind: "pull request"; readonly number: number };

export interface DiffFile {
  /** Unique within the diff. */
  readonly id: string;
  /** Repository of a thread that works in several; null for the thread's own folder. */
  readonly repository: string | null;
  readonly path: string;
  /** Set when the file was renamed. */
  readonly previousPath: string | null;
  readonly change: "added" | "changed" | "deleted" | "renamed";
  readonly additions: number;
  readonly deletions: number;
}

export interface DiffState {
  readonly source: DiffSource;
  readonly files: ReadonlyArray<DiffFile>;
  /** What the branch is compared with. */
  readonly base: string | null;
  readonly loading: boolean;
  /** The server cut the diff at its size limit, so files may be missing. */
  readonly truncated: boolean;
  readonly problem: string | null;
}

export interface Diff extends Signal<DiffState> {
  /** The unified patch of one file, loaded when asked for. */
  patch(fileId: string): Promise<{ readonly ok: true; readonly text: string } | Failure>;
  /** Reads again, for example after a turn ended. The old files stay until the new ones are there. */
  refresh(): void;
  close(): void;
}

export interface Commit {
  readonly sha: string;
  readonly subject: string;
  readonly committedAt: number;
}

export interface DiffArea {
  diff(ref: ThreadRef, source: DiffSource, options?: { readonly ignoreWhitespace?: boolean }): Diff;
  /** The commits of the thread's branch, newest first. */
  commits(
    ref: Place,
    base?: string,
  ): Promise<{ readonly ok: true; readonly commits: ReadonlyArray<Commit> } | Failure>;
}
