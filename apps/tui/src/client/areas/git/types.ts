import type { GitStackedAction } from "@t3tools/contracts/git";
import type { Place } from "../../place.ts";
import type { Failure, Result, Signal } from "../../types.ts";

/** What T3 can do in one go. A `create_pr` pushes first when it has to. */
export type GitAction = GitStackedAction;

export interface GitFile {
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
}

export interface PullRequestLink {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly state: "open" | "closed" | "merged";
  readonly draft: boolean;
}

export interface GitConfirmation {
  readonly title: string;
  readonly text: string;
  readonly proceed: string;
}

export interface GitState {
  readonly loading: boolean;
  readonly problem: string | null;
  readonly repository: boolean;
  /** null when no branch is checked out. */
  readonly branch: string | null;
  readonly onDefaultBranch: boolean;
  /** The branch has a counterpart on the remote. */
  readonly tracked: boolean;
  /** The remote has not answered yet, so `tracked`, `ahead`, `behind` and `pullRequest` may be those of before. */
  readonly asking: boolean;
  readonly remote: boolean;
  readonly ahead: number;
  readonly behind: number;
  /**
   * Every changed file. Git counts no lines for new ones, and a folder that is new as a whole is one entry that ends in
   * "/". What to commit is chosen by handing paths to `run`.
   */
  readonly files: ReadonlyArray<GitFile>;
  readonly additions: number;
  readonly deletions: number;
  readonly pullRequest: PullRequestLink | null;
  /** The step T3 offers first, such as "Commit & push". `hint` says why nothing can be done. */
  readonly next: {
    readonly label: string;
    readonly does: GitAction | "pull" | "open_pr" | null;
    readonly hint: string | null;
  };
  /** Each step on its own and, when it cannot be done now, why. */
  readonly steps: ReadonlyArray<{
    readonly does: "commit" | "push" | "create_pr" | "open_pr";
    readonly label: string;
    readonly unavailable: string | null;
  }>;
  /** Actions to ask about first, because they would reach the default branch. */
  readonly confirm: Partial<Record<GitAction, GitConfirmation>>;
  /** What this client runs now. */
  readonly running: {
    readonly label: string;
    /** The repository's hook that runs, and the last line it printed. */
    readonly hook: string | null;
    readonly output: string | null;
    readonly startedAt: number;
    readonly canCancel: boolean;
  } | null;
}

export type GitDone =
  | {
      readonly ok: true;
      readonly title: string;
      readonly detail: string | null;
      /** The pull request it made or found. */
      readonly url: string | null;
    }
  | (Failure & {
      /** What the repository's hooks printed, when one of them refused. */
      readonly output?: string;
      /**
       * Set when only Git knows the reason: T3 does not pass its words on. This command in a shell of the thread shows
       * them.
       */
      readonly shell?: string;
    });

export interface Git extends Signal<GitState> {
  run(
    action: GitAction,
    options?: {
      /** Left out: T3 writes one from the changes. */
      readonly message?: string;
      /** Left out: every changed file. */
      readonly files?: ReadonlyArray<string>;
      /** Commits on a new branch instead of the current one. */
      readonly onNewBranch?: boolean;
    },
  ): Promise<GitDone>;
  /** Stops a push. Other steps finish on their own. */
  cancel(): void;
  pull(): Promise<GitDone>;
  /** Fails when local changes are in the way. */
  switchTo(branch: string): Promise<Result>;
  /** Creates a branch here and switches to it. */
  createBranch(name: string): Promise<Result>;
  /**
   * For a pull request in the person's own words: pushes what is new and gives the page where the forge has them filled
   * in, so that only its button is left. T3 lets clients create one only with a text by a model, see `run`.
   */
  pullRequestPage(own: { readonly title: string; readonly text: string }): Promise<
    | {
        readonly ok: true;
        readonly url: string;
        /** The text was too long for an address and has to be pasted. */
        readonly withoutText: boolean;
      }
    | Failure
  >;
  /** Makes the folder a repository. */
  init(): Promise<Result>;
  /** Where the repository could be published, with what is missing. */
  hosts(): Promise<{ readonly ok: true; readonly hosts: ReadonlyArray<PublishHost> } | Failure>;
  publish(input: {
    readonly host: string;
    /** `owner/name`. */
    readonly repository: string;
    readonly visibility: "private" | "public";
  }): Promise<GitDone>;
  /** Asks the remote again. */
  refresh(): Promise<Result>;
  close(): void;
}

export interface PublishHost {
  readonly id: string;
  readonly label: string;
  readonly account: string | null;
  /** Why it cannot be used now. */
  readonly unavailable: string | null;
}

export interface GitArea {
  git(place: Place): Git;
}
