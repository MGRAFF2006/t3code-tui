/** The areas before the connection part is loaded: every question waits for it instead of failing. */
import type { Diff, DiffState } from "./areas/diffs/types.ts";
import type { Search, SearchState } from "./areas/search/types.ts";
import type { OlderSettled } from "./areas/settled/types.ts";
import type { Suggester, Suggestions } from "./areas/suggest/types.ts";
import type { LiveClient } from "./live.ts";
import { createSignal } from "./signal.ts";
import type { Failure, Signal, T3Client } from "./types.ts";

interface Handle<S> extends Signal<S> {
  readonly close: () => void;
}

type Areas = Pick<T3Client, "older" | "search" | "suggest" | "diff">;

export function lateAreas(input: {
  readonly loading: Promise<LiveClient>;
  readonly live: () => LiveClient | null;
  /** Why the client cannot start, read when it is shown. */
  readonly broken: () => string;
}): Areas {
  const { loading, live, broken } = input;

  /** Shows `initial` until the real one exists, then follows it. */
  const late = <S extends { readonly problem: string | null }, H extends Handle<S>>(
    initial: S,
    open: (client: LiveClient) => H,
  ) => {
    const state = createSignal<S>(initial);
    let handle: H | null = null;
    let closed = false;
    const ready = loading.then((client) => {
      const opened = open(client);
      handle = opened;
      opened.subscribe(() => state.set(opened.get()));
      state.set(opened.get());
      if (closed) opened.close();
      return opened;
    });
    ready.catch(() => state.set({ ...initial, problem: broken() }));
    return {
      get: state.get,
      subscribe: state.subscribe,
      ready,
      close: () => {
        closed = true;
        handle?.close();
      },
    };
  };

  const older = late<OlderSettled, Handle<OlderSettled>>(
    { count: 0, loading: false, problem: null },
    (client) => ({
      ...client.older,
      close: () => {},
    }),
  );

  return {
    older: { get: older.get, subscribe: older.subscribe },
    search: () => {
      const now = live();
      if (now) return now.search();
      const { ready, ...signal } = late<SearchState, Search>(
        { query: "", hits: [], pending: true, problem: null },
        (client) => client.search(),
      );
      return {
        ...signal,
        set: (query) =>
          void ready.then(
            (search) => search.set(query),
            () => {},
          ),
      };
    },
    suggest: (target) => {
      const now = live();
      if (now) return now.suggest(target);
      const { ready, ...signal } = late<Suggestions, Suggester>(
        { at: null, items: [], pending: false, problem: null },
        (client) => client.suggest(target),
      );
      return {
        ...signal,
        update: (text, cursor) =>
          void ready.then(
            (suggester) => suggester.update(text, cursor),
            () => {},
          ),
      };
    },
    diff: (ref, source, options) => {
      const now = live();
      if (now) return now.diff(ref, source, options);
      const { ready, ...signal } = late<DiffState, Diff>(
        { source, files: [], base: null, loading: true, truncated: false, problem: null },
        (client) => client.diff(ref, source, options),
      );
      return {
        ...signal,
        patch: (id) =>
          ready.then(
            (diff) => diff.patch(id),
            (): Failure => ({ ok: false, message: broken() }),
          ),
        refresh: () => {},
      };
    },
  };
}
