/** Which pull requests and issues belong to a thread. */
import { resolveIssueLinkTarget } from "@t3tools/client-runtime/issue-links";
import {
  pullRequestLinkProject,
  resolveLinkPullRequestInput,
} from "@t3tools/client-runtime/pull-request-link-input";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { planThreadPullRequestMutation } from "@t3tools/client-runtime/thread-pull-request-compatibility";
import type { ThreadIssueLink } from "@t3tools/contracts/issue";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { askQuery } from "../../ask.ts";
import { commandResult, failure } from "../../errors.ts";
import type { ThreadServices } from "../../thread.ts";
import type { Result, ThreadRef } from "../../types.ts";
import { linkedIssues } from "../issues/rows.ts";
import { pullRequestKey } from "./rows.ts";
import type { LinkActions } from "./types.ts";

const QUIET = { reportFailure: false } as const;
const NO_ISSUE =
  "This address is no issue of a project on that machine. Its tracker may not be connected there.";

export function linkActions(
  services: ThreadServices,
  ref: ThreadRef,
  /** What the page shows as linked. */
  links: () => {
    readonly pullRequests: ReadonlyArray<ThreadPullRequestLink>;
    readonly issues: ReadonlyArray<ThreadIssueLink>;
  },
): LinkActions {
  const { atoms, registry, hostLabel } = services;
  const { environmentId, threadId } = ref;
  const shell = () => registry.get(atoms.threadShells.threadShellAtom(ref));
  const projects = () =>
    registry
      .get(atoms.projects.projectsAtom)
      .filter((project) => project.environmentId === environmentId);
  const answer = (result: Parameters<typeof commandResult>[0], fallback: string) =>
    commandResult(result, hostLabel(environmentId), fallback);
  const findPullRequest = (key: string) =>
    links().pullRequests.find(
      ({ host, repository, number }) =>
        pullRequestKey({ environmentId, host, repository, number }) === key,
    );

  const setPullRequest = async (
    reference: { host: string; repository: string; number: number; url: string },
    linked: boolean,
  ): Promise<Result> => {
    const plan = planThreadPullRequestMutation({
      capabilities: registry.get(atoms.server.configValueAtom(environmentId))?.environment
        .capabilities,
      threadId,
      reference,
      linked,
    });
    if (plan === null)
      return failure(`T3 on ${hostLabel(environmentId)} is too old to link pull requests.`);
    return plan.type === "thread.pull-request.link"
      ? answer(
          await runAtomCommand(
            registry,
            atoms.commands.linkPullRequest,
            { environmentId, input: plan.input },
            QUIET,
          ),
          "The pull request could not be linked.",
        )
      : answer(
          await runAtomCommand(
            registry,
            atoms.commands.unlinkPullRequest,
            { environmentId, input: plan.input },
            QUIET,
          ),
          "The pull request could not be unlinked.",
        );
  };

  return {
    linkPullRequest: async (reference) => {
      const thread = shell();
      const project = projects().find((candidate) => candidate.id === thread?.projectId);
      const resolved = resolveLinkPullRequestInput({
        reference,
        project: pullRequestLinkProject(project?.repositoryIdentity),
        hasProject: () => true,
      });
      if (resolved === null) return failure("Enter the address of a pull request, or its number.");
      return "error" in resolved ? failure(resolved.error) : setPullRequest(resolved.link, true);
    },
    unlinkPullRequest: async (key) => {
      const link = findPullRequest(key);
      return link ? setPullRequest(link, false) : failure("It is not linked any more.");
    },
    watchPullRequest: async (key, watching) => {
      const link = findPullRequest(key);
      if (!link) return failure("It is not linked any more.");
      const { host, repository, number } = link;
      return answer(
        await runAtomCommand(
          registry,
          atoms.commands.watchPullRequest,
          { environmentId, input: { threadId, host, repository, number, watching } },
          QUIET,
        ),
        "The pull request could not be watched.",
      );
    },
    linkIssue: async (url) => {
      const trackers = await askQuery(
        services,
        atoms.issueTrackers.connections({ environmentId, input: {} }),
        environmentId,
        "The issue trackers could not be read.",
      );
      const target = resolveIssueLinkTarget({
        url: url.trim(),
        projects: projects(),
        preferredProjectId: shell()?.projectId,
        ...(trackers.ok ? { trackers: trackers.value } : {}),
      });
      if (target === null) return failure(NO_ISSUE);
      // T3 keeps the title with the link, so the issue is read once.
      const issue = await askQuery(
        services,
        atoms.issues.detail({ environmentId, input: target.ref }),
        environmentId,
        "This issue could not be read.",
      );
      if (!issue.ok) return issue;
      const { tracker, host, scope, key, displayKey, title, url: address } = issue.value;
      return answer(
        await runAtomCommand(
          registry,
          atoms.commands.linkIssue,
          {
            environmentId,
            input: {
              threadId,
              tracker,
              host,
              scope,
              key,
              projectId: target.ref.projectId,
              url: address,
              displayKey,
              title,
              source: "manual",
            },
          },
          QUIET,
        ),
        "The issue could not be linked.",
      );
    },
    unlinkIssue: async (key) => {
      const link = links().issues.find((candidate) =>
        linkedIssues([candidate], environmentId).some((entry) => entry.key === key),
      );
      if (!link) return failure("It is not linked any more.");
      const { tracker, host, scope, key: issue } = link;
      return answer(
        await runAtomCommand(
          registry,
          atoms.commands.unlinkIssue,
          { environmentId, input: { threadId, tracker, host, scope, key: issue } },
          QUIET,
        ),
        "The issue could not be unlinked.",
      );
    },
  };
}
