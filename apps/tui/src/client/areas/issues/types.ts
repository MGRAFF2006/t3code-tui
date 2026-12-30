import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  IssueInvolvement,
  IssueListSort,
  IssueListState,
  IssueReactionContent,
} from "@t3tools/contracts/issue";
import type { Failure, Result, Signal, ThreadRef } from "../../types.ts";
import type { Choice, Reaction } from "../pulls/types.ts";

export interface IssueRef {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  /** `github`, `linear`, `jira` and so on. */
  readonly tracker: string;
  readonly host: string;
  /** The repository, team or project it is in. */
  readonly scope: string;
  readonly key: string;
}

export interface IssueRow {
  readonly key: string;
  readonly ref: IssueRef;
  /** `#12` or `ENG-12`. */
  readonly number: string;
  readonly title: string;
  readonly url: string;
  readonly author: string | null;
  readonly projectTitle: string;
  readonly open: boolean;
  /** The tracker's own word for the state. */
  readonly state: string;
  readonly assignees: ReadonlyArray<string>;
  readonly labels: ReadonlyArray<string>;
  readonly comments: number;
  readonly updatedAt: number;
}

export interface IssueSearch {
  readonly state: IssueListState;
  readonly involvement: IssueInvolvement;
  readonly query: string;
  readonly sort: IssueListSort;
}

export interface IssueListView {
  readonly search: IssueSearch;
  readonly rows: ReadonlyArray<IssueRow>;
  readonly loading: boolean;
  readonly more: boolean;
  readonly problem: string | null;
  readonly failures: ReadonlyArray<{ readonly project: string; readonly message: string }>;
}

export interface IssueList extends Signal<IssueListView> {
  set(search: Partial<IssueSearch>): void;
  loadMore(): Promise<Result>;
  refresh(): void;
  close(): void;
}

/** Comments and what happened to the issue, oldest first. */
export type IssueEntry =
  | {
      readonly kind: "comment";
      readonly id: string;
      readonly author: string | null;
      readonly text: string;
      readonly at: number;
      /** Hidden from the customer. */
      readonly internal: boolean;
      readonly reactions: ReadonlyArray<Reaction>;
    }
  /** "closed this as completed", to be read after the name. */
  | {
      readonly kind: "event";
      readonly id: string;
      readonly author: string | null;
      readonly text: string;
      readonly at: number;
    };

export interface IssueDetails extends IssueRow {
  readonly text: string;
  readonly createdAt: number;
  readonly reactions: ReadonlyArray<Reaction>;
  readonly entries: ReadonlyArray<IssueEntry>;
  readonly hasEarlier: boolean;
  readonly pullRequests: ReadonlyArray<{
    readonly repository: string;
    readonly number: number;
    readonly title: string;
    readonly url: string;
    readonly state: "open" | "closed" | "merged";
    readonly closesIssue: boolean;
  }>;
  readonly can: {
    /** Why nothing can be written, if so. */
    readonly blocked: string | null;
    readonly comment: boolean;
    readonly edit: boolean;
    readonly labels: boolean;
    readonly assignees: boolean;
    readonly react: boolean;
    /** States it can go to, by name. */
    readonly states: ReadonlyArray<{ readonly name: string; readonly open: boolean }>;
    /** A comment stays internal unless it is sent with `public`. */
    readonly internalComments: boolean;
  };
}

export interface IssueState {
  readonly ref: IssueRef;
  readonly loading: boolean;
  readonly problem: string | null;
  readonly details: IssueDetails | null;
  readonly threads: ReadonlyArray<{
    readonly ref: ThreadRef;
    readonly title: string;
    readonly settled: boolean;
  }>;
}

export interface Issue extends Signal<IssueState> {
  loadEarlier(): Promise<Result>;
  comment(text: string, audience?: "internal" | "public"): Promise<Result>;
  edit(change: { readonly title?: string; readonly text?: string }): Promise<Result>;
  /** One of `can.states`. */
  setState(name: string): Promise<Result>;
  /** `comment` null means the issue itself. */
  react(comment: string | null, content: IssueReactionContent, on: boolean): Promise<Result>;
  choices(): Promise<
    | {
        readonly ok: true;
        readonly labels: ReadonlyArray<Choice>;
        readonly assignees: ReadonlyArray<Choice>;
      }
    | Failure
  >;
  /** The complete lists, by the ids of `choices`. */
  setLabels(ids: ReadonlyArray<string>): Promise<Result>;
  setAssignees(ids: ReadonlyArray<string>): Promise<Result>;
  refresh(): void;
  close(): void;
}

/** Where a new issue can go. */
export interface IssuePlace {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly projectTitle: string;
  readonly tracker: string;
  readonly host: string;
  readonly scope: string;
}

export interface IssueTemplate {
  readonly name: string;
  readonly about: string;
  readonly title: string;
  readonly text: string;
  readonly labels: ReadonlyArray<string>;
}

/** An issue that belongs to a thread. */
export interface LinkedIssue {
  readonly key: string;
  readonly ref: IssueRef;
  readonly number: string;
  readonly title: string;
  readonly url: string;
}

export interface IssueArea {
  issues(search?: Partial<IssueSearch>): IssueList;
  issue(ref: IssueRef): Issue;
  issuePlaces(): Promise<
    { readonly ok: true; readonly places: ReadonlyArray<IssuePlace> } | Failure
  >;
  issueTemplates(place: IssuePlace): Promise<
    | {
        readonly ok: true;
        readonly blank: boolean;
        readonly templates: ReadonlyArray<IssueTemplate>;
      }
    | Failure
  >;
  createIssue(
    place: IssuePlace,
    issue: {
      readonly title: string;
      readonly text: string;
      readonly labels: ReadonlyArray<string>;
    },
  ): Promise<{ readonly ok: true; readonly ref: IssueRef; readonly url: string } | Failure>;
}
