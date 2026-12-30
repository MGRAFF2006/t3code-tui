/** Pull requests of every connected machine in one list. */
import {
  type EnvironmentPullRequestEntry,
  mergePullRequestLists,
  pullRequestProjectQueries,
} from "@t3tools/client-runtime/pull-request-list-merge";
import { parsePullRequestQuery } from "@t3tools/client-runtime/pull-request-query";
import { matchesPullRequestQuery } from "@t3tools/shared/pullRequestComposerTrigger";
import { act, type Asker } from "../../ask.ts";
import { openPagedList, type Rereadable } from "../paged-list.ts";
import { pullRequestRow } from "./rows.ts";
import type { PullRequestList, PullRequestSearch } from "./types.ts";

const PAGE = 50;

type Entry = EnvironmentPullRequestEntry;
/** The forge only orders by the last change, so this orders what is loaded. */
const sorted = (entries: ReadonlyArray<Entry>, sort: PullRequestSearch["sort"]) =>
  sort === "updated"
    ? entries
    : entries.toSorted((a, b) => {
        const by = Date.parse(b.createdAt) - Date.parse(a.createdAt);
        return sort === "newest" ? by : -by;
      });

export function openPullRequestList(
  services: Asker,
  first: Partial<PullRequestSearch> = {},
): PullRequestList & Rereadable {
  const { atoms } = services;
  const start: PullRequestSearch = {
    state: "open",
    involvement: "all",
    query: "",
    sort: "updated",
    ...first,
  };
  /** The last answer without words, to find parts of words in. */
  let unfiltered: {
    readonly scope: string;
    readonly entries: ReadonlyArray<Entry>;
    readonly viewers: Readonly<Record<string, string>>;
  } = { scope: "", entries: [], viewers: {} };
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
    rows: (pages, { state, involvement, query, sort }) => {
      const list = mergePullRequestLists(pages);
      const { text, filters } = parsePullRequestQuery(query);
      const scope = JSON.stringify([state, involvement, filters]);
      if (!text && list) unfiltered = { scope, entries: list.entries, viewers: list.viewers };
      const viewers = list?.viewers ?? unfiltered.viewers;
      const searching = new Set(
        list?.providers.filter(({ searchesOnHost }) => searchesOnHost).map(({ host }) => host),
      );
      const found = (list?.entries ?? []).filter(
        (entry) => !text || searching.has(entry.host) || matchesPullRequestQuery(entry, text),
      );
      // Forges find whole words. A part of one still finds what was on the screen before.
      const urls = new Set(found.map(({ url }) => url));
      const seen =
        text && unfiltered.scope === scope
          ? unfiltered.entries.filter(
              (entry) => !urls.has(entry.url) && matchesPullRequestQuery(entry, text),
            )
          : [];
      return sorted([...found, ...seen], sort).map((entry) => pullRequestRow(entry, viewers));
    },
  });
}
