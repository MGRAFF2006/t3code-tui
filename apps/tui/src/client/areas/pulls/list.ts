/** Pull requests of every connected machine in one list. */
import {
  mergePullRequestLists,
  pullRequestProjectQueries,
} from "@t3tools/client-runtime/pull-request-list-merge";
import { parsePullRequestQuery } from "@t3tools/client-runtime/pull-request-query";
import { act, type Asker } from "../../ask.ts";
import { openPagedList, type Rereadable } from "../paged-list.ts";
import { pullRequestRow } from "./rows.ts";
import type { PullRequestList, PullRequestSearch } from "./types.ts";

const PAGE = 50;

export function openPullRequestList(
  services: Asker,
  first: Partial<PullRequestSearch> = {},
): PullRequestList & Rereadable {
  const { atoms } = services;
  const start: PullRequestSearch = { state: "open", involvement: "all", query: "", ...first };
  return openPagedList({
    services,
    start,
    unreadable: "The pull requests could not be read.",
    query: atoms.pullRequests.list,
    forget: (environmentId) =>
      act(
        services,
        atoms.pullRequests.invalidate,
        environmentId,
        {},
        "The list was not read again.",
      ),
    targets: (get, { state, involvement, query }, connected) => {
      const { text, filters } = parsePullRequestQuery(query);
      // A repository that is on two machines is only read by one of them.
      return pullRequestProjectQueries(get(atoms.projects.projectsAtom), connected).map(
        ({ environmentId, projectIds }) => ({
          environmentId,
          input: {
            state,
            involvement,
            limit: PAGE,
            ...(Object.keys(filters).length > 0 ? { filters } : {}),
            ...(text ? { query: text } : {}),
            ...(projectIds ? { projectIds } : {}),
          },
        }),
      );
    },
    rows: (pages) => {
      const list = mergePullRequestLists(pages);
      return list?.entries.map((entry) => pullRequestRow(entry, list.viewers)) ?? [];
    },
  });
}
