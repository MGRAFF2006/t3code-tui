/** T3's Git status in the words and rules of its other clients. Pure. */
import {
  buildMenuItems,
  changeRequestTerminologyFor,
  type DefaultBranchConfirmableAction,
  getGitActionDisabledReason,
  requiresDefaultBranchConfirmation,
  resolveDefaultBranchActionDialogCopy,
  resolveQuickAction,
  type VcsActionState,
} from "@t3tools/client-runtime/state/vcs";
import type { VcsStatusResult } from "@t3tools/contracts/git";
import type { GitAction, GitConfirmation, GitState } from "./types.ts";

const REACH_THE_REMOTE: ReadonlyArray<DefaultBranchConfirmableAction> = [
  "push",
  "create_pr",
  "commit_push",
  "commit_push_pr",
];

const NO_COUNTS = { ahead: 0, behind: 0, additions: 0, deletions: 0 };

function confirmations(status: VcsStatusResult): Partial<Record<GitAction, GitConfirmation>> {
  const { refName: branchName, isDefaultRef } = status;
  if (branchName === null) return {};
  return Object.fromEntries(
    REACH_THE_REMOTE.filter((action) =>
      requiresDefaultBranchConfirmation(action, isDefaultRef),
    ).map((action) => {
      const copy = resolveDefaultBranchActionDialogCopy({
        action,
        branchName,
        includesCommit: action.startsWith("commit") || status.hasWorkingTreeChanges,
        terminology: changeRequestTerminologyFor(status),
      });
      return [action, { title: copy.title, text: copy.description, proceed: copy.continueLabel }];
    }),
  );
}

export function gitState(
  status: VcsStatusResult | null,
  action: VcsActionState | null,
  problem: string | null,
  asking: boolean,
): GitState {
  const busy = action?.isRunning === true;
  const running: GitState["running"] = busy
    ? {
        label: action.currentLabel ?? "Working",
        hook: action.hookName,
        output: action.lastOutputLine,
        startedAt: action.hookStartedAtMs ?? action.phaseStartedAtMs ?? 0,
        canCancel: action.cancel !== undefined,
      }
    : null;
  if (status === null)
    return {
      loading: problem === null,
      problem,
      repository: false,
      branch: null,
      onDefaultBranch: false,
      tracked: false,
      asking,
      remote: false,
      ...NO_COUNTS,
      files: [],
      pullRequest: null,
      next: { label: "Commit", does: null, hint: null },
      steps: [],
      confirm: {},
      running,
    };
  const { hasPrimaryRemote: hasOriginRemote, isDefaultRef, pr, workingTree } = status;
  const quick = resolveQuickAction(status, busy, isDefaultRef, hasOriginRemote);
  return {
    loading: false,
    problem,
    repository: status.isRepo,
    branch: status.refName,
    onDefaultBranch: isDefaultRef,
    tracked: status.hasUpstream,
    asking,
    remote: hasOriginRemote,
    ahead: status.aheadCount,
    behind: status.behindCount,
    files: workingTree.files.map(({ path, insertions, deletions }) => ({
      path,
      additions: insertions,
      deletions,
    })),
    additions: workingTree.insertions,
    deletions: workingTree.deletions,
    pullRequest: pr && {
      number: pr.number,
      title: pr.title,
      url: pr.url,
      state: pr.state,
      draft: pr.isDraft === true,
    },
    next: {
      label: quick.label,
      does:
        quick.kind === "run_action"
          ? (quick.action ?? null)
          : quick.kind === "run_pull"
            ? "pull"
            : quick.kind === "open_pr"
              ? "open_pr"
              : null,
      hint: quick.hint ?? null,
    },
    steps: buildMenuItems(status, busy, hasOriginRemote).map((item) => ({
      does: item.kind === "open_pr" ? "open_pr" : (item.dialogAction ?? "commit"),
      label: item.label,
      unavailable: getGitActionDisabledReason({
        item,
        gitStatus: status,
        isBusy: busy,
        hasOriginRemote,
      }),
    })),
    confirm: confirmations(status),
    running,
  };
}
