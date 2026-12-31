/** Search with T3's own ranking and requests: titles from what is loaded, messages and older threads from the servers. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- the edge between atoms and the interface
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import {
  appThreadOpens,
  createThreadSearchResultsAtomFamily,
  filterSearchableThreads,
  makeThreadSearchKey,
  type SettledThreadSearch,
  type ShownOrder,
  THREAD_SEARCH_SETTLE_MS,
  threadSearchMatchKey,
  threadSearchSubject,
  visibleThreadSearch,
} from "@t3tools/client-runtime/state/thread-search";
import { messageSearchTokens, pickedQuery } from "@t3tools/shared/paletteSearch";
import { normalizeThreadSearchQuery } from "@t3tools/shared/String";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { Atoms } from "../../atoms.ts";
import type { Searchable } from "../../rows.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Overview, Result, Signal, ThreadRef } from "../../types.ts";
import { orderThreads } from "./order.ts";
import type { Search, SearchArea, SearchHit, SearchState } from "./types.ts";

const DEBOUNCE_MS = 120;

export type Visit = (
  ref: ThreadRef,
  input: { readonly visitedAt: string; readonly opened: true; readonly searchQuery: string },
) => Promise<Result>;

export function createSearch(input: {
  readonly atoms: Atoms;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly overview: Signal<Overview>;
  readonly searchable: () => Searchable;
  readonly visit: Visit;
}): SearchArea {
  const { atoms, registry, overview, searchable, visit } = input;
  const olderSettledBefore = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get) => get(atoms.olderSettled.olderSettledAtom(environmentId))?.before ?? null),
  );
  const family = createThreadSearchResultsAtomFamily({
    getSearchAtom: (environmentId, search) =>
      search.olderSettledBefore === undefined
        ? atoms.orchestration.threadSearch({ environmentId, input: search })
        : atoms.olderSettled.searchAtom(environmentId, search),
    olderSettledBefore,
    labelPrefix: "tui:thread-search",
  });

  return {
    search: (open = null): Search => {
      const openKey = open && threadSearchMatchKey(open);
      // As it was when somebody began, so that rows do not move while time passes.
      const now = Date.now();
      let shown: ShownOrder | null = null;
      /** The results that keep their places from now on, and what makes them do so. */
      let settledKey: string | null = null;
      let settling: ReturnType<typeof setTimeout> | null = null;
      const state = createSignal<SearchState>({
        query: "",
        hits: [],
        title: null,
        pending: false,
        problem: null,
      });
      let timer: ReturnType<typeof setTimeout> | null = null;
      let settled: SettledThreadSearch | null = null;
      let asked: {
        readonly key: string;
        readonly query: string;
        readonly stop: () => void;
      } | null = null;
      let query = "";
      let fits = false;

      const read = () => {
        const normalized = normalizeThreadSearchQuery(query);
        const result = asked && registry.get(family.results(asked.key));
        const ready =
          asked &&
          result &&
          asked.query === normalized &&
          (!result.isLoading || result.matches.length > 0)
            ? { query: asked.query, matches: result.matches }
            : null;
        if (ready !== null) settled = ready;
        const visible = visibleThreadSearch(normalized, ready, settled);
        const { threads, rowOf } = searchable();
        const hosts = overview.get().hosts;
        const labels = new Map(hosts.map((host) => [host.environmentId, host.label]));
        // Without a project there is no name anybody would look for.
        const titles = new Map(
          overview
            .get()
            .projects.map((project) => [
              `${project.environmentId}:${project.id}`,
              project.scratch ? null : project.title,
            ]),
        );
        const shownKey = asked !== null && visible.query === asked.query ? asked.key : null;
        const found = orderThreads({
          threads: filterSearchableThreads(threads),
          keyOf: (thread) =>
            threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
          keyOfMatch: threadSearchMatchKey,
          subjectOf: (thread) =>
            threadSearchSubject(
              thread,
              titles.get(`${thread.environmentId}:${thread.projectId}`) ?? null,
              // The machine's name only tells threads apart when there are several.
              labels.size > 1 ? (labels.get(thread.environmentId) ?? null) : undefined,
            ),
          query,
          fits,
          open: openKey,
          now,
          messages: {
            query: visible.query,
            matches: visible.matches,
            locked: shownKey !== null && shownKey === settledKey,
          },
          shown,
        });
        ({ shown } = found);
        if (shownKey !== null && shownKey !== settledKey && settling === null)
          settling = setTimeout(
            () => {
              settling = null;
              settledKey = shownKey;
            },
            result?.isLoading ? THREAD_SEARCH_SETTLE_MS : 0,
          );
        const pending = timer !== null || result?.isLoading === true;
        state.set(
          keep(state.get(), {
            query,
            hits: keepRows(
              state.get().hits,
              found.hits.map(({ thread, place, match }): SearchHit => ({
                row: rowOf(thread),
                place,
                snippet: match?.snippet ?? null,
                messageId: match?.messageId ?? null,
              })),
              (hit) => hit.row.key,
            ),
            title: found.title,
            pending,
            inMessages: messageSearchTokens(normalized).long.length > 0,
            problem:
              result?.failed && !pending
                ? "Messages could not be searched. These are the threads known here."
                : null,
          }),
        );
      };

      const askServers = () => {
        timer = null;
        const normalized = normalizeThreadSearchQuery(query);
        const environmentIds = [
          ...enabledEnvironmentIds(registry.get(atoms.catalog.catalogValueAtom)),
        ].filter(
          (environmentId) =>
            registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) === "connected",
        );
        const worthwhile =
          messageSearchTokens(normalized).long.length > 0 ||
          (normalized.length >= 2 &&
            environmentIds.some((id) => registry.get(olderSettledBefore(id)) !== null));
        const previous = asked;
        asked = null;
        if (settling !== null) clearTimeout(settling);
        settling = null;
        if (worthwhile && environmentIds.length > 0) {
          const key = makeThreadSearchKey(environmentIds, normalized);
          const stops = [
            registry.subscribe(family.results(key), () => queueMicrotask(read)),
            ...environmentIds.map((environmentId) =>
              atoms.families.mountRows(
                registry,
                environmentId,
                `search:${key}`,
                family.rows(key, environmentId),
              ),
            ),
          ];
          asked = {
            key,
            query: normalized,
            stop: () => {
              for (const stop of stops) stop();
            },
          };
        }
        previous?.stop();
        read();
      };

      // Words typed before a machine was there are asked again once it is.
      const reachable = () =>
        overview
          .get()
          .hosts.flatMap(({ environmentId, phase }) =>
            phase === "connected" ? [environmentId] : [],
          )
          .join();
      let reached = reachable();
      const stopOverview = overview.subscribe(() => {
        const now = reachable();
        if (now === reached || query === "" || timer !== null) {
          reached = now;
          return read();
        }
        reached = now;
        askServers();
      });
      return {
        get: state.get,
        subscribe: state.subscribe,
        set: (next, has = false) => {
          if (next === query && has === fits) return;
          fits = has;
          if (next === query) return read();
          query = next;
          if (timer !== null) clearTimeout(timer);
          timer = setTimeout(askServers, DEBOUNCE_MS);
          read();
        },
        picked: (ref, typed) => {
          const shell = registry.get(atoms.threadShells.threadShellAtom(ref));
          if (typed.trim() === "" || shell === null || threadSearchMatchKey(ref) === openKey)
            return;
          // The page says that it was opened as well, unless this is known to have done so.
          appThreadOpens.claim(ref.environmentId, ref.threadId, Date.now());
          // What came in since the last visit is only seen once the page shows it.
          const visitedAt = shell.lastVisitedAt ?? shell.createdAt;
          void visit(ref, { visitedAt, opened: true, searchQuery: pickedQuery(typed) });
        },
        close: () => {
          if (timer !== null) clearTimeout(timer);
          if (settling !== null) clearTimeout(settling);
          stopOverview();
          asked?.stop();
        },
      };
    },
  };
}
