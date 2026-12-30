/** Threads, projects and models behind `@`, and pull requests behind `#`, found and written the way T3's apps do. */
import {
  matchComposerProjectItems,
  matchComposerThreadItems,
} from "@t3tools/client-runtime/composerThreadItems";
import {
  formatComposerModelMention,
  rankComposerModelMentions,
} from "@t3tools/client-runtime/composer-model-mentions";
import { appThreadOpens } from "@t3tools/client-runtime/state/thread-search";
import { threadPullRequestKeyOf } from "@t3tools/client-runtime/thread-pull-requests";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  composerPullRequestsFromLinks,
  filterComposerPullRequestMatches,
  withLinkedComposerPullRequestsFirst,
} from "@t3tools/shared/composerPullRequestMatches";
import { serializeComposerFileLink } from "@t3tools/shared/composerTrigger";
import { matchesPullRequestQuery } from "@t3tools/shared/pullRequestComposerTrigger";
import { formatThreadLink } from "@t3tools/shared/threadLinks";
import { type Answer, type Asker, askQuery } from "../../ask.ts";
import { modelChoices } from "../../models.ts";
import type { Suggestion, SuggestTarget } from "./types.ts";

const NO_MACHINES = new Map<EnvironmentId, string>();
const LISTED = 99;
const SHOWN = 12;

const projectOf = ({ atoms, registry }: Asker, target: SuggestTarget): ProjectId | null =>
  "threadId" in target
    ? (registry.get(atoms.threadShells.threadShellAtom(target))?.projectId ?? null)
    : target.projectId;

export function mentions(
  services: Asker,
  target: SuggestTarget,
  query: string,
  now: number,
): ReadonlyArray<Suggestion> {
  const { atoms, registry } = services;
  const { environmentId } = target;
  const threads = matchComposerThreadItems({
    shells: registry.get(atoms.threadShells.navigationThreadShellsAtom),
    environmentId,
    // Only the agent's own machine: which others it reaches is not asked here.
    linkedEnvironments: NO_MACHINES,
    excludeThreadId: "threadId" in target ? target.threadId : null,
    query,
    now,
    threadOpens: appThreadOpens,
  }).map(({ id, thread, label, description }): Suggestion => ({
    id,
    kind: "thread",
    label,
    description,
    insert: `${formatThreadLink(thread, label)} `,
  }));
  const config = registry.get(atoms.server.configValueAtom(environmentId));
  const choices = config
    ? modelChoices({
        config,
        projectId: projectOf(services, target),
        current: null,
        fallback: null,
      }).filter(({ unavailable }) => unavailable === null)
    : [];
  const models = rankComposerModelMentions(
    choices,
    query,
    ({ selection, label, providerLabel }) => ({
      name: label,
      slug: selection.model,
      driverKind: selection.instanceId as never,
      providerDisplayName: providerLabel,
    }),
  ).map(({ candidate: { selection, label, providerLabel } }): Suggestion => ({
    id: `model:${selection.instanceId}:${selection.model}`,
    kind: "model",
    label,
    description: providerLabel,
    insert: `${formatComposerModelMention(selection.instanceId, selection.model)} `,
  }));
  const projects = matchComposerProjectItems({
    projects: registry.get(atoms.projects.projectsAtom),
    environmentId,
    query,
  }).map(({ id, path, label, description }): Suggestion => ({
    id,
    kind: "project",
    label,
    description,
    insert: `${serializeComposerFileLink(path)} `,
  }));
  return [...threads, ...models, ...projects];
}

export async function pullRequestMentions(
  services: Asker,
  target: SuggestTarget,
  query: string,
): Promise<Answer<ReadonlyArray<Suggestion>>> {
  const { atoms, registry } = services;
  const { environmentId } = target;
  const projectId = projectOf(services, target);
  const project =
    projectId && registry.get(atoms.projects.projectAtom({ environmentId, projectId }));
  const identity = project ? project.repositoryIdentity : null;
  const repository =
    identity?.owner && identity.name ? `${identity.owner}/${identity.name}` : identity?.displayName;
  if (!projectId || !repository) return { ok: true, value: [] };
  const number = /^\d*$/u.test(query);
  const listed = await askQuery(
    services,
    atoms.pullRequests.list({
      environmentId,
      input: { state: "all", projectId, limit: LISTED, ...(number ? {} : { query }) },
    }),
    environmentId,
    "The pull requests could not be read.",
  );
  if (!listed.ok) return listed;
  const { entries, providers } = listed.value;
  const linked = composerPullRequestsFromLinks(
    ("threadId" in target
      ? registry.get(atoms.threadShells.threadShellAtom(target))?.source.pullRequests
      : undefined) ?? [],
    projectId,
  );
  const own = entries.filter(
    (entry) =>
      entry.projectId === projectId && entry.repository.toLowerCase() === repository.toLowerCase(),
  );
  const matches = number
    ? filterComposerPullRequestMatches({
        keyOf: threadPullRequestKeyOf,
        entries: own,
        linked,
        projectId,
        repository,
        query,
        limit: SHOWN,
      })
    : withLinkedComposerPullRequestsFirst({
        keyOf: threadPullRequestKeyOf,
        matches: own.filter(
          (entry) =>
            providers.find(({ host }) => host === entry.host)?.searchesOnHost === true ||
            matchesPullRequestQuery(entry, query),
        ),
        linked,
        query,
        limit: SHOWN,
      });
  return {
    ok: true,
    value: matches.map(({ url, title, ...entry }) => ({
      id: `pull request:${url}`,
      kind: "pull request",
      label: `#${entry.number}`,
      description: title,
      insert: `[#${entry.number}](${url}) `,
    })),
  };
}
