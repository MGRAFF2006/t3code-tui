/** Reads older settled threads in pages, with the same frontier rule as the other clients. */
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isListedSettledThread,
  type OlderSettledScope,
  settledShelfFrontier,
  sortOlderSettledScopes,
  unloadedOlderSettledCount,
  wantedOlderSettledPages,
} from "@t3tools/client-runtime/state/threads";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { Atoms } from "../../atoms.ts";
import { failure } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { OlderSettled, SettledArea } from "./types.ts";

const PAGE_ROWS = 25;
const PROBLEM = "Older settled threads could not be loaded. Try again.";

export type ListedAtom = Atom.Atom<(thread: EnvironmentThreadShell) => boolean>;

export interface LiveSettled extends SettledArea {
  /** Which settled rows the overview may show: none that would later turn up above others. */
  readonly listedAtom: ListedAtom;
  readonly close: () => void;
}

export function createSettled(atoms: Atoms, registry: AtomRegistry.AtomRegistry): LiveSettled {
  const pagesAtom = Atom.make<ReadonlyMap<EnvironmentId, number>>(new Map()).pipe(Atom.keepAlive);
  const scopesAtom = Atom.make((get) =>
    sortOlderSettledScopes(
      [...enabledEnvironmentIds(get(atoms.catalog.catalogValueAtom))].map(
        (environmentId): OlderSettledScope => ({ environmentId, projectIds: null }),
      ),
    ),
  );
  const shelfAtom = Atom.make((get) => {
    const pages = get(pagesAtom);
    return get(
      atoms.olderSettled.shelfAtom(
        get(scopesAtom).map((scope) => ({ scope, pages: pages.get(scope.environmentId) ?? 0 })),
      ),
    );
  });
  const listedAtom: ListedAtom = Atom.make((get) => {
    const frontier = settledShelfFrontier([...get(shelfAtom).values()]);
    return (thread: EnvironmentThreadShell) => isListedSettledThread(thread.source, frontier);
  });
  const settledThreads = () =>
    registry
      .get(atoms.threadShells.navigationThreadShellsAtom)
      .filter((thread) => thread.settledOverride === "settled");
  const settledRows = () => settledThreads().length;
  /**
   * A merge or close settles a thread at the time it was last used. It then waits below the frontier although this
   * client has it, and without this nothing in the list would lead to it.
   */
  const heldBack = () => {
    const isListed = registry.get(listedAtom);
    return settledThreads().filter((thread) => !isListed(thread)).length;
  };

  /** Rows the shelf should reach before loading stops. */
  let wanted = 0;
  let waiting: Array<(result: Result) => void> = [];
  const older = createSignal<OlderSettled>({ count: 0, loading: false, problem: null });
  const releases = new Map<string, () => void>();

  const settle = (result: Result) => {
    for (const resolve of waiting) resolve(result);
    waiting = [];
  };
  const refresh = () => {
    const shelf = registry.get(shelfAtom);
    const scopes = registry.get(scopesAtom);
    const pages = registry.get(pagesAtom);
    const mounted = new Set<string>();
    for (const scope of scopes) {
      const count = pages.get(scope.environmentId) ?? 0;
      if (count === 0) continue;
      const key = atoms.olderSettled.rowsKey(scope, count);
      mounted.add(key);
      if (!releases.has(key))
        releases.set(
          key,
          atoms.families.mountRows(
            registry,
            scope.environmentId,
            key,
            atoms.olderSettled.pageRowsAtom(scope, count),
          ),
        );
    }
    for (const [key, release] of releases) {
      if (mounted.has(key)) continue;
      release();
      releases.delete(key);
    }
    const states = scopes.flatMap(({ environmentId }) =>
      (pages.get(environmentId) ?? 0) > 0 ? [shelf.get(environmentId)?.pages.status] : [],
    );
    const loading = states.includes("pending");
    const failed = states.includes("failed");
    older.set(
      keep(older.get(), {
        count:
          heldBack() +
          unloadedOlderSettledCount({
            olderSettled: (environmentId) => shelf.get(environmentId)?.older ?? null,
            scopes,
            threads: registry.get(atoms.threadShells.threadShellsAtom),
          }),
        loading,
        problem: failed ? PROBLEM : null,
      }),
    );
    if (loading) return;
    if (failed) return settle(failure(PROBLEM));
    const next = wantedOlderSettledPages({
      requested: pages,
      environments: shelf,
      listedCount: settledRows(),
      visibleCount: wanted,
    });
    if (next === pages) settle({ ok: true });
    else registry.set(pagesAtom, next);
  };
  const stops = [
    registry.subscribe(shelfAtom, () => queueMicrotask(refresh)),
    // The quiet ones, which leave out the steps of agents at work: those settle nothing.
    registry.subscribe(atoms.threadShells.quietThreadShellsAtom, () => queueMicrotask(refresh)),
  ];
  let closed = false;
  queueMicrotask(() => {
    if (!closed) refresh();
  });

  return {
    older: { get: older.get, subscribe: older.subscribe },
    listedAtom,
    loadOlder: () =>
      new Promise((resolve) => {
        waiting.push(resolve);
        if (older.get().problem !== null) {
          const pages = registry.get(pagesAtom);
          for (const scope of registry.get(scopesAtom)) {
            const count = pages.get(scope.environmentId) ?? 0;
            if (count > 0) atoms.olderSettled.retryPages(registry, scope, count);
          }
        } else wanted = settledRows() + PAGE_ROWS;
        refresh();
      }),
    close: () => {
      closed = true;
      for (const stop of stops) stop();
      for (const release of releases.values()) release();
      settle({ ok: true });
    },
  };
}
