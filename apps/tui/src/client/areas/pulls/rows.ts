/** Pull requests in the words of this client. Pure. */
import {
  allowedPullRequestMergeMethods,
  allowedPullRequestUpdateMethods,
  canPerformPullRequestAction,
} from "@t3tools/client-runtime/pull-request-actions";
import {
  canEditPullRequestChangeRequest,
  canEditPullRequestComment,
  canResolvePullRequestThread,
} from "@t3tools/client-runtime/pull-request-editing";
import type { EnvironmentPullRequestEntry } from "@t3tools/client-runtime/pull-request-list-merge";
import { resolveThreadCurrentPullRequestLink } from "@t3tools/client-runtime/thread-pull-requests";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  PullRequestAction,
  type PullRequestActivity,
  type PullRequestComment,
  pullRequestConversationThreads,
  type PullRequestDetail,
  type PullRequestReaction,
  type PullRequestThreadComment,
} from "@t3tools/contracts/pullRequest";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import type { ThreadRow } from "../../types.ts";
import type {
  Discussed,
  LinkedPullRequest,
  PullRequestDetails,
  PullRequestRef,
  PullRequestRow,
  Reaction,
  Remark,
} from "./types.ts";

export const pullRequestKey = ({
  environmentId,
  host,
  repository,
  number,
}: Omit<PullRequestRef, "projectId">) =>
  `${environmentId}:${host}/${repository}#${number}`.toLowerCase();

const same = (left: string | null | undefined, right: string | null | undefined) =>
  left != null && right != null && left.toLowerCase() === right.toLowerCase();

export function pullRequestRow(
  entry: EnvironmentPullRequestEntry,
  viewers: Readonly<Record<string, string>>,
): PullRequestRow {
  const { environmentId, projectId, host, repository, number } = entry;
  const ref = { environmentId, projectId, host, repository, number };
  const viewer = entry.viewer ?? viewers[`${environmentId} ${host}`];
  return {
    key: pullRequestKey(ref),
    ref,
    title: entry.title,
    url: entry.url,
    author: entry.author?.login ?? null,
    projectTitle: entry.projectTitle,
    branch: entry.headBranch,
    base: entry.baseBranch,
    state: entry.state,
    draft: entry.isDraft,
    labels: entry.labels.map(({ name }) => name),
    review: entry.reviewDecision ?? null,
    checks: entry.checksState ?? null,
    conflicts: entry.mergeability === "conflicting",
    forYou: entry.viewerReviewRequested,
    mine: same(viewer, entry.author?.login),
    createdAt: Date.parse(entry.createdAt),
    updatedAt: Date.parse(entry.updatedAt),
  };
}

export const reactionsOf = (
  reactions: ReadonlyArray<PullRequestReaction> | undefined,
): ReadonlyArray<Reaction> =>
  reactions?.map(({ content, count, viewerHasReacted }) => ({
    content,
    count,
    mine: viewerHasReacted,
  })) ?? [];

const remark = (
  detail: PullRequestDetail,
  comment: PullRequestComment | PullRequestThreadComment,
  kind: "issue-comment" | "review-comment" | null,
): Remark => ({
  id: comment.id,
  editable: kind && canEditPullRequestComment(detail, { ...comment, kind }) ? kind : null,
  author: comment.author?.login ?? null,
  text: comment.body,
  at: Date.parse(comment.createdAt),
  url: comment.url,
  reactions: reactionsOf(comment.reactions),
});

function discussion(
  detail: PullRequestDetail,
  activity: PullRequestActivity,
): ReadonlyArray<Discussed> {
  return [
    ...activity.comments.map((comment): Discussed => {
      const { kind } = comment;
      return kind === "review"
        ? { kind, verdict: comment.reviewState, ...remark(detail, comment, null) }
        : { kind: "comment", ...remark(detail, comment, kind) };
    }),
    ...pullRequestConversationThreads(activity).map((thread): Discussed => ({
      kind: "thread",
      id: thread.id,
      at: Date.parse(thread.comments[0]?.createdAt ?? "") || 0,
      path: thread.path,
      line: thread.line,
      side: thread.side,
      resolved: thread.isResolved,
      outdated: thread.isOutdated,
      canResolve: detail.capabilities.review.resolve && canResolvePullRequestThread(detail, thread),
      remarks: thread.comments.map((comment) => remark(detail, comment, "review-comment")),
      hidden: Math.max(0, (thread.commentCount ?? 0) - thread.comments.length),
    })),
  ].toSorted((left, right) => left.at - right.at);
}

export function pullRequestDetails(
  detail: PullRequestDetail,
  activity: PullRequestActivity | null,
): PullRequestDetails {
  const { capabilities, viewerPermissions: may } = detail;
  return {
    title: detail.title,
    text: detail.body,
    url: detail.url,
    author: detail.author?.login ?? null,
    state: detail.state,
    draft: detail.isDraft,
    branch: detail.headBranch,
    base: detail.baseBranch,
    headSha: detail.headSha ?? null,
    files: detail.changedFiles,
    additions: detail.additions,
    deletions: detail.deletions,
    createdAt: Date.parse(detail.createdAt),
    updatedAt: Date.parse(detail.updatedAt),
    mergeable: detail.mergeability,
    behind: detail.behindBy ?? (detail.baseComparison === "up-to-date" ? 0 : null),
    autoMerge: detail.autoMergeEnabled === true,
    review: detail.reviewDecision ?? null,
    reviewers: detail.reviewers.map(({ login }) => login),
    labels: detail.labels.map(({ name }) => name),
    checks: detail.checks.map(({ name, status, description, url, required }) => ({
      name,
      status,
      description,
      url,
      required: required === true,
    })),
    reactions: reactionsOf(activity?.reactions),
    commits:
      activity?.commits.map(({ oid, messageHeadline, committedDate }) => ({
        sha: oid,
        subject: messageHeadline,
        at: Date.parse(committedDate),
      })) ?? [],
    discussion: activity ? discussion(detail, activity) : [],
    discussionCut:
      activity !== null && (activity.commentsTruncated || activity.reviewThreadsTruncated === true),
    can: {
      actions: PullRequestAction.literals.filter((action) =>
        canPerformPullRequestAction(detail, action),
      ),
      mergeMethods: allowedPullRequestMergeMethods(detail),
      updateMethods: allowedPullRequestUpdateMethods(detail),
      verdicts: capabilities.review.verdicts.filter((verdict) => may.verdicts.includes(verdict)),
      comment: capabilities.comment && may.comment,
      commentOnLines: capabilities.review.inlineComment && may.comment,
      edit: canEditPullRequestChangeRequest(detail),
      labels: capabilities.labels === true && may.labels !== false,
      reviewers: capabilities.reviewers.request && may.requestReviewers,
      react: capabilities.reactions === true,
      markViewed: capabilities.viewedFiles !== undefined,
      artifacts: capabilities.artifacts === true,
      stacks: capabilities.stacks === true,
    },
  };
}

/** Links keep a snapshot of the pull request, so they show without asking the forge. */
/** The one T3's apps show in the row of a thread. */
export function shownPullRequest(
  links: ReadonlyArray<ThreadPullRequestLink> | undefined,
): ThreadRow["pullRequest"] {
  const link = resolveThreadCurrentPullRequestLink(links ?? []);
  if (link == null) return null;
  const { number, snapshot } = link;
  // One that was linked just now is not looked at yet; T3 calls it open until then.
  const state = snapshot?.state ?? "open";
  return { number, state: state === "open" && snapshot?.isDraft === true ? "draft" : state };
}

export const linkedPullRequests = (
  links: ReadonlyArray<ThreadPullRequestLink> | undefined,
  environmentId: EnvironmentId,
  projectId: ProjectId,
): ReadonlyArray<LinkedPullRequest> =>
  visibleThreadPullRequests(links ?? []).map((link) => {
    const { host, repository, number, snapshot } = link;
    const ref = { environmentId, projectId, host, repository, number };
    return {
      key: pullRequestKey(ref),
      ref,
      title: snapshot?.title ?? `#${number}`,
      url: link.url,
      state: snapshot?.state ?? "open",
      draft: snapshot?.isDraft === true,
      checks: snapshot?.checksState ?? null,
      review: snapshot?.reviewDecision ?? null,
      watched: link.watch !== undefined,
    };
  });
