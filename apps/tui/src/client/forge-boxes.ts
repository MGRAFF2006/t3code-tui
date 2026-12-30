/** Pull requests and issues as the interface uses them. */
import type { DiffState } from "./areas/diffs/types.ts";
import type { ReviewGuide, ReviewGuideState } from "./areas/guide/types.ts";
import type { Issue, IssueList, IssueListView, IssueState } from "./areas/issues/types.ts";
import type {
  PullRequest,
  PullRequestList,
  PullRequestListView,
  PullRequestState,
} from "./areas/pulls/types.ts";
import type { Diff } from "./areas/diffs/types.ts";
import type { Forges, ForgesState, RepositoryAccount } from "./areas/forges/types.ts";
import type { Trackers, TrackersState } from "./areas/trackers/types.ts";
import { SIGN_IN_START, signInBox } from "./sign-in-box.ts";
import type { T3Client } from "./types.ts";
import type { Bridge } from "./worker/bridge.ts";
import { forward } from "./worker/forward.ts";

const LOADING = { loading: true, problem: null } as const;
const NOTHING_YET = { rows: [], more: false, failures: [], ...LOADING } as const;

export const forgeAreas = (
  bridge: Bridge,
): Pick<
  T3Client,
  | "pullRequests"
  | "pullRequest"
  | "pullRequestDiff"
  | "reviewGuide"
  | "issues"
  | "issue"
  | "forges"
  | "signInForge"
  | "repositoryAccount"
  | "trackers"
> => ({
  forges: (environmentId) =>
    forward<ForgesState, Forges>(
      bridge.watch<"forges", ForgesState>("forges", [environmentId], {
        ...LOADING,
        locked: null,
        forges: [],
      }),
      ["turnHost", "chooseAccount", "setRule", "setLogin", "tokenPage", "signOutApp"],
      ["refresh"],
    ),
  repositoryAccount: (environmentId, projectId) =>
    bridge.watch<"repositoryAccount", RepositoryAccount>(
      "repositoryAccount",
      [environmentId, projectId],
      {
        loading: true,
        repository: null,
        account: null,
        asking: true,
        problem: null,
        because: "nothing",
        name: "",
        appReaches: null,
        pushes: null,
      },
    ),
  signInForge: (environmentId, kind) =>
    signInBox(bridge.watch("signInForge", [environmentId, kind], SIGN_IN_START)),
  trackers: (environmentId) =>
    forward<TrackersState, Trackers>(
      bridge.watch<"trackers", TrackersState>("trackers", [environmentId], {
        ...LOADING,
        locked: null,
        accounts: [],
      }),
      ["connect", "disconnect", "bind"],
      ["refresh"],
    ),
  pullRequests: (search) =>
    forward<PullRequestListView, PullRequestList>(
      bridge.watch<"pullRequests", PullRequestListView>("pullRequests", [search], {
        ...NOTHING_YET,
        search: { state: "open", involvement: "all", query: "", sort: "updated", ...search },
      }),
      ["loadMore"],
      ["set", "refresh"],
    ),
  pullRequest: (ref) =>
    forward<PullRequestState, PullRequest>(
      bridge.watch<"pullRequest", PullRequestState>("pullRequest", [ref], {
        ...LOADING,
        ref,
        details: null,
        threads: [],
        stack: null,
      }),
      [
        "act",
        "edit",
        "comment",
        "editRemark",
        "reply",
        "resolve",
        "react",
        "review",
        "labels",
        "setLabel",
        "reviewers",
        "setReviewer",
        "viewed",
        "setViewed",
        "checkOut",
        "stack",
        "artifacts",
      ],
      ["refresh"],
    ),
  pullRequestDiff: (ref, commit) =>
    forward<DiffState, Diff>(
      bridge.watch<"pullRequestDiff", DiffState>("pullRequestDiff", [ref, commit], {
        ...LOADING,
        source:
          commit === undefined
            ? { kind: "pull request", number: ref.number }
            : { kind: "commit", sha: commit },
        files: [],
        base: null,
        truncated: false,
      }),
      ["patch"],
      ["refresh"],
    ),
  reviewGuide: (ref) =>
    forward<ReviewGuideState, ReviewGuide>(
      bridge.watch<"reviewGuide", ReviewGuideState>("reviewGuide", [ref], {
        ...LOADING,
        unavailable: null,
        guide: null,
        writingSince: null,
        failed: null,
        failedAt: null,
        canWrite: false,
        writer: null,
        noWriter: null,
      }),
      ["write", "excerpt"],
      ["refresh"],
    ),
  issues: (search) =>
    forward<IssueListView, IssueList>(
      bridge.watch<"issues", IssueListView>("issues", [search], {
        ...NOTHING_YET,
        search: { state: "open", involvement: "all", query: "", sort: "updated", ...search },
      }),
      ["loadMore"],
      ["set", "refresh"],
    ),
  issue: (ref) =>
    forward<IssueState, Issue>(
      bridge.watch<"issue", IssueState>("issue", [ref], {
        ...LOADING,
        ref,
        details: null,
        threads: [],
      }),
      [
        "loadEarlier",
        "comment",
        "edit",
        "setState",
        "react",
        "choices",
        "setLabels",
        "setAssignees",
      ],
      ["refresh"],
    ),
});
