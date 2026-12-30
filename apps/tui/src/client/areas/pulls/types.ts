import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  PullRequestAction,
  PullRequestCheckStatus,
  PullRequestInvolvement,
  PullRequestListState,
  PullRequestMergeMethod,
  PullRequestReactionContent,
  PullRequestReviewPosition,
  PullRequestReviewVerdict,
  PullRequestUpdateMethod,
} from "@t3tools/contracts/pullRequest";
import type { Failure, Result, Signal, ThreadRef } from "../../types.ts";
import type { Diff } from "../diffs/types.ts";

export interface PullRequestRef {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly host: string;
  readonly repository: string;
  readonly number: number;
}

export interface PullRequestRow {
  readonly key: string;
  readonly ref: PullRequestRef;
  readonly title: string;
  readonly url: string;
  readonly author: string | null;
  readonly projectTitle: string;
  readonly branch: string;
  readonly base: string;
  readonly state: "open" | "closed" | "merged";
  readonly draft: boolean;
  readonly labels: ReadonlyArray<string>;
  readonly review: "approved" | "changes-requested" | "review-required" | null;
  readonly checks: "passing" | "failing" | "pending" | null;
  readonly conflicts: boolean;
  /** Your review was asked for. */
  readonly forYou: boolean;
  readonly mine: boolean;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface PullRequestSearch {
  readonly state: PullRequestListState;
  readonly involvement: PullRequestInvolvement;
  /** Words, and GitHub's qualifiers such as `label:bug author:kim draft:true`. */
  readonly query: string;
  /** Of what is loaded: the forge itself only knows the last change. */
  readonly sort: "updated" | "newest" | "oldest";
}

export interface PullRequestListView {
  readonly search: PullRequestSearch;
  /** Of all machines. The same one on two machines is listed once. */
  readonly rows: ReadonlyArray<PullRequestRow>;
  readonly loading: boolean;
  readonly more: boolean;
  readonly problem: string | null;
  /** Projects that could not be read, for example because nobody is signed in there. */
  readonly failures: ReadonlyArray<{ readonly project: string; readonly message: string }>;
}

export interface PullRequestList extends Signal<PullRequestListView> {
  set(search: Partial<PullRequestSearch>): void;
  loadMore(): Promise<Result>;
  refresh(): void;
  close(): void;
}

export interface Remark {
  readonly id: string;
  /** What editing it has to name. null when it cannot be edited. */
  readonly editable: "issue-comment" | "review-comment" | null;
  readonly author: string | null;
  readonly text: string;
  readonly at: number;
  readonly url: string | null;
  readonly reactions: ReadonlyArray<Reaction>;
}
export interface Reaction {
  readonly content: PullRequestReactionContent;
  readonly count: number;
  readonly mine: boolean;
}

/** One thing in the discussion, oldest first. */
export type Discussed =
  | ({ readonly kind: "comment" } & Remark)
  | ({ readonly kind: "review"; readonly verdict: string | null } & Remark)
  | {
      readonly kind: "thread";
      readonly id: string;
      readonly at: number;
      /** null for a thread on the whole pull request. */
      readonly path: string | null;
      readonly line: number | null;
      readonly side: "left" | "right";
      readonly resolved: boolean;
      readonly outdated: boolean;
      readonly canResolve: boolean;
      readonly remarks: ReadonlyArray<Remark>;
      /** Remarks that are only on the forge. */
      readonly hidden: number;
    };

export interface Check {
  readonly name: string;
  readonly status: PullRequestCheckStatus;
  readonly description: string | null;
  readonly url: string | null;
  readonly required: boolean;
}

export interface PullRequestDetails {
  readonly title: string;
  readonly text: string;
  readonly url: string;
  readonly author: string | null;
  readonly state: "open" | "closed" | "merged";
  readonly draft: boolean;
  readonly branch: string;
  readonly base: string;
  readonly headSha: string | null;
  readonly files: number;
  readonly additions: number;
  readonly deletions: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly mergeable: "mergeable" | "conflicting" | "unknown";
  /** Commits of the base that the branch does not have. null when the forge does not say. */
  readonly behind: number | null;
  readonly autoMerge: boolean;
  readonly review: PullRequestRow["review"];
  readonly reviewers: ReadonlyArray<string>;
  readonly labels: ReadonlyArray<string>;
  readonly checks: ReadonlyArray<Check>;
  readonly reactions: ReadonlyArray<Reaction>;
  readonly commits: ReadonlyArray<{
    readonly sha: string;
    readonly subject: string;
    readonly at: number;
  }>;
  readonly discussion: ReadonlyArray<Discussed>;
  /** The forge holds more of the discussion than is shown. */
  readonly discussionCut: boolean;
  /** What you may do right now: the forge can, your account may and the state fits. */
  readonly can: {
    readonly actions: ReadonlyArray<PullRequestAction>;
    readonly mergeMethods: ReadonlyArray<PullRequestMergeMethod>;
    readonly updateMethods: ReadonlyArray<PullRequestUpdateMethod>;
    readonly verdicts: ReadonlyArray<PullRequestReviewVerdict>;
    readonly comment: boolean;
    readonly commentOnLines: boolean;
    readonly edit: boolean;
    readonly labels: boolean;
    readonly reviewers: boolean;
    readonly react: boolean;
    readonly markViewed: boolean;
    readonly artifacts: boolean;
    /** The forge knows stacks, so a merge has to ask for one first. */
    readonly stacks: boolean;
  };
}

/** Pull requests that build on each other, from the one on `base` upwards. */
export interface Stack {
  readonly number: number;
  readonly base: string;
  readonly layers: ReadonlyArray<{
    readonly number: number;
    readonly title: string | null;
    readonly state: "open" | "closed" | "merged";
    readonly draft: boolean;
    readonly headSha: string | null;
  }>;
  /** What a merge of this one brings in: the open ones below it, and itself. */
  readonly merges: ReadonlyArray<number>;
  /** GitHub is asked to merge them as one. Other forges take those below along with a plain merge. */
  readonly asOne: boolean;
  /** Why these cannot be merged now. */
  readonly blocked: string | null;
}

/** Something an agent or a workflow put beside a pull request, such as a report. */
export interface Artifact {
  readonly name: string;
  readonly author: string | null;
  readonly sha: string | null;
  /** Markdown. null: only the browser shows it. */
  readonly text: string | null;
  readonly url: string | null;
}

export interface PullRequestState {
  readonly ref: PullRequestRef;
  readonly loading: boolean;
  readonly problem: string | null;
  readonly details: PullRequestDetails | null;
  /** Threads that belong to it. */
  readonly threads: ReadonlyArray<{
    readonly ref: ThreadRef;
    readonly title: string;
    readonly settled: boolean;
  }>;
  /** null: it is in none, or that is not known yet. */
  readonly stack: Stack | null;
}

/** Something that can be switched on or off, such as a label or a reviewer. */
export interface Choice {
  readonly id: string;
  readonly label: string;
  readonly detail: string | null;
  readonly on: boolean;
}

export interface LineComment {
  readonly path: string;
  /** The old name of a renamed file. */
  readonly previousPath?: string;
  readonly position: PullRequestReviewPosition;
  readonly text: string;
}

export interface PullRequest extends Signal<PullRequestState> {
  /** One of `can.actions`. A merge fails when someone pushed since this was read. */
  act(
    action: PullRequestAction,
    options?: {
      readonly mergeMethod?: PullRequestMergeMethod;
      readonly updateMethod?: PullRequestUpdateMethod;
      /** The commit the person decided on. Left out: the newest one this client knows. */
      readonly headSha?: string | null;
      /** For a merge: the stack the person saw. One that belongs to another, or to one nobody saw, is not merged. */
      readonly stack?: Stack | null;
    },
  ): Promise<Result>;
  edit(change: { readonly title?: string; readonly text?: string }): Promise<Result>;
  comment(text: string): Promise<Result>;
  editRemark(id: string, kind: "issue-comment" | "review-comment", text: string): Promise<Result>;
  reply(threadId: string, text: string): Promise<Result>;
  resolve(threadId: string, resolved: boolean): Promise<Result>;
  /** `subject` null means the pull request itself. */
  react(subject: string | null, content: PullRequestReactionContent, on: boolean): Promise<Result>;
  /** Sends the verdict with every line comment in one review. */
  review(input: {
    readonly verdict: PullRequestReviewVerdict;
    readonly text: string;
    readonly comments: ReadonlyArray<LineComment>;
  }): Promise<Result>;
  labels(): Promise<{ readonly ok: true; readonly choices: ReadonlyArray<Choice> } | Failure>;
  setLabel(id: string, on: boolean): Promise<Result>;
  reviewers(
    query?: string,
  ): Promise<{ readonly ok: true; readonly choices: ReadonlyArray<Choice> } | Failure>;
  setReviewer(id: string, on: boolean): Promise<Result>;
  /** Paths marked as viewed. */
  viewed(): Promise<{ readonly ok: true; readonly paths: ReadonlyArray<string> } | Failure>;
  setViewed(path: string, viewed: boolean): Promise<Result>;
  /**
   * Checks the branch out in a worktree. Start a thread there with `workspace: { kind: "existing", … }`, and link it with
   * `linkPullRequest`. `project` switches the project's own folder instead.
   */
  checkOut(where?: "worktree" | "project"): Promise<
    | {
        readonly ok: true;
        readonly path: string;
        readonly branch: string;
        /** false when own commits or edits there kept it from the newest state. */
        readonly current: boolean;
      }
    | Failure
  >;
  /** The stack it is in as the forge has it now, or null, and what is known of those a merge takes along with it. */
  stack(): Promise<
    | {
        readonly ok: true;
        readonly stack: Stack | null;
        readonly along: ReadonlyArray<{
          readonly number: number;
          /** null: it could not be read. */
          readonly details: PullRequestDetails | null;
        }>;
      }
    | Failure
  >;
  /** For the newest commit, a few at a time from page 1. */
  artifacts(
    page: number,
  ): Promise<
    | { readonly ok: true; readonly artifacts: ReadonlyArray<Artifact>; readonly more: boolean }
    | Failure
  >;
  refresh(): void;
  close(): void;
}

/** A pull request that belongs to a thread. */
export interface LinkedPullRequest {
  readonly key: string;
  readonly ref: PullRequestRef;
  readonly title: string;
  readonly url: string;
  readonly state: "open" | "closed" | "merged";
  readonly draft: boolean;
  readonly checks: PullRequestRow["checks"];
  readonly review: PullRequestRow["review"];
  /** T3 wakes the agent when checks end or someone says something. */
  readonly watched: boolean;
}

export interface PullRequestArea {
  pullRequests(search?: Partial<PullRequestSearch>): PullRequestList;
  pullRequest(ref: PullRequestRef): PullRequest;
  /** All its changes, or those of one commit. */
  pullRequestDiff(ref: PullRequestRef, commit?: string): Diff;
}

/** Part of `ThreadHandle`. */
export interface LinkActions {
  /** By address, or by number for the thread's own repository. */
  linkPullRequest(reference: string): Promise<Result>;
  unlinkPullRequest(key: string): Promise<Result>;
  watchPullRequest(key: string, watch: boolean): Promise<Result>;
  /** By address. */
  linkIssue(url: string): Promise<Result>;
  unlinkIssue(key: string): Promise<Result>;
}
