/** Issues in the words of this client. Pure. */
import { issueEventSentence, issueWriteAccess } from "@t3tools/client-runtime/issue-presentation";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  IssueComment,
  IssueDetail,
  IssueListEntry,
  IssueSummary,
  ThreadIssueLink,
} from "@t3tools/contracts/issue";
import { reactionsOf } from "../pulls/rows.ts";
import type { IssueDetails, IssueEntry, IssueRef, IssueRow, LinkedIssue } from "./types.ts";

export const issueKey = ({ environmentId, tracker, host, scope, key }: IssueRef) =>
  `${environmentId}:${tracker}:${host}/${scope}#${key}`.toLowerCase();

const refOf = (
  issue: Pick<IssueSummary, "tracker" | "host" | "scope" | "key"> & {
    readonly projectId: ProjectId;
  },
  environmentId: EnvironmentId,
): IssueRef => ({
  environmentId,
  projectId: issue.projectId,
  tracker: issue.tracker,
  host: issue.host,
  scope: issue.scope,
  key: issue.key,
});

export function issueRow(entry: IssueListEntry, environmentId: EnvironmentId): IssueRow {
  const ref = refOf(entry, environmentId);
  return {
    key: issueKey(ref),
    ref,
    number: entry.displayKey,
    title: entry.title,
    url: entry.url,
    author: entry.author?.login ?? null,
    projectTitle: entry.projectTitle,
    open: entry.state.category === "open",
    state: entry.state.name,
    assignees: entry.assignees.map(({ login }) => login),
    labels: entry.labels.map(({ name }) => name),
    comments: entry.commentCount,
    updatedAt: Date.parse(entry.updatedAt),
  };
}

export function issueDetails(
  detail: IssueDetail,
  environmentId: EnvironmentId,
  earlier: {
    readonly comments: ReadonlyArray<IssueComment>;
    readonly cursor: string | null;
  } | null,
): IssueDetails {
  const may = issueWriteAccess(detail, true);
  const entries: ReadonlyArray<IssueEntry> = [
    ...[...(earlier?.comments ?? []), ...detail.comments].map((comment): IssueEntry => ({
      kind: "comment",
      id: comment.id,
      author: comment.author?.login ?? null,
      text: comment.body,
      at: Date.parse(comment.createdAt),
      internal: comment.internal === true,
      reactions: reactionsOf(comment.reactions),
    })),
    ...detail.events.map((event): IssueEntry => ({
      kind: "event",
      id: event.id,
      author: event.actor?.login ?? null,
      text: issueEventSentence(event),
      at: Date.parse(event.createdAt),
    })),
  ].toSorted((left, right) => left.at - right.at);
  return {
    ...issueRow(detail, environmentId),
    text: detail.body,
    createdAt: Date.parse(detail.createdAt),
    reactions: reactionsOf(detail.reactions),
    entries,
    hasEarlier: (earlier ? earlier.cursor : detail.commentsCursor) !== null,
    pullRequests: detail.linkedPullRequests.map(
      ({ repository, number, title, url, state, closesIssue }) => ({
        repository,
        number,
        title,
        url,
        state,
        closesIssue,
      }),
    ),
    can: {
      blocked: may.blocked,
      comment: may.comment,
      edit: may.edit,
      labels: may.labels,
      assignees: may.assignees,
      react: may.react,
      states: may.states.map(({ name, category }) => ({ name, open: category === "open" })),
      internalComments: detail.commentAudiences === true,
    },
  };
}

export const linkedIssues = (
  links: ReadonlyArray<ThreadIssueLink> | undefined,
  environmentId: EnvironmentId,
): ReadonlyArray<LinkedIssue> =>
  links?.map((link) => {
    const ref = refOf(link, environmentId);
    return {
      key: issueKey(ref),
      ref,
      number: link.displayKey,
      title: link.title,
      url: link.url,
    };
  }) ?? [];
