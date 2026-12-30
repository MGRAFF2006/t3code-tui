/** Search with T3's own ranking and requests: titles from what is loaded, messages and older threads from the servers. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- the edge between atoms and the interface
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import { searchThreadList } from "@t3tools/client-runtime/state/thread-list";
import {
  createThreadSearchResultsAtomFamily,
  filterSearchableThreads,
  makeThreadSearchKey,
  type SettledThreadSearch,
  threadSearchMatchKey,
  visibleThreadSearch,
} from "@t3tools/client-runtime/state/thread-search";
import { messageSearchTokens } from "@t3tools/shared/paletteSearch";
import { normalizeThreadSearchQuery } from "@t3tools/shared/String";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { Atoms } from "../../atoms.ts";
import type { Searchable } from "../../rows.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Overview, Signal } from "../../types.ts";
import type { Search, SearchArea, SearchHit, SearchState } from "./types.ts";

const DEBOUNCE_MS = 120;

export function createSearch(input: {
  readonly atoms: Atoms;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly overview: Signal<Overview>;
  readonly searchable: () => Searchable;
}): SearchArea {
  const { atoms, registry, overview, searchable } = input;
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
    search: (): Search => {
      const state = createSignal<SearchState>({
        query: "",
        hits: [],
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
        const matches = new Map(
          visible.matches.map((match) => [threadSearchMatchKey(match), match]),
        );
        const { threads, rowOf } = searchable();
        const labels = new Map(
          overview.get().hosts.map((host) => [host.environmentId, host.label]),
        );
        const titles = new Map(
          overview
            .get()
            .projects.map((project) => [`${project.environmentId}:${project.id}`, project.title]),
        );
        const { results, contentMatches } = searchThreadList(
          filterSearchableThreads(threads),
          query,
          new Map([...matches.keys()].map((key) => [key, {}])),
          Date.now(),
          {
            projectTitleOf: (thread) => titles.get(`${thread.environmentId}:${thread.projectId}`),
            // The machine's name only tells threads apart when there are several.
            environmentLabelOf: (thread) =>
              labels.size > 1 ? labels.get(thread.environmentId) : null,
          },
        );
        const byMessage = new Set(contentMatches);
        const pending = timer !== null || result?.isLoading === true;
        state.set(
          keep(state.get(), {
            query,
            hits: keepRows(
              state.get().hits,
              results.map((thread): SearchHit => {
                const match = byMessage.has(thread)
                  ? matches.get(
                      threadSearchMatchKey({
                        environmentId: thread.environmentId,
                        threadId: thread.id,
                      }),
                    )
                  : undefined;
                return {
                  row: rowOf(thread),
                  snippet: match?.snippet ?? null,
                  messageId: match?.messageId ?? null,
                };
              }),
              (hit) => hit.row.key,
            ),
            pending,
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
        set: (next) => {
          if (next === query) return;
          query = next;
          if (timer !== null) clearTimeout(timer);
          timer = setTimeout(askServers, DEBOUNCE_MS);
          read();
        },
        close: () => {
          if (timer !== null) clearTimeout(timer);
          stopOverview();
          asked?.stop();
        },
      };
    },
  };
}
