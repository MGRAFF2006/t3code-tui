/** A searchable list that every connected machine adds to, page by page. Pull requests and issues are such lists. */
// oxlint-disable effecttsgo/global-timers -- the edge between atoms and the interface
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type { Asker } from "../ask.ts";
import { done, errorSentence, failure } from "../errors.ts";
import { createSignal, keep, keepRows } from "../signal.ts";
import type { Result, Signal } from "../types.ts";

const DEBOUNCE_MS = 300;

type Cursors = Readonly<Record<string, string>>;
export interface Target<Input> {
  readonly environmentId: EnvironmentId;
  readonly input: Input;
}

export interface PagedView<Search, Row> {
  readonly search: Search;
  readonly rows: ReadonlyArray<Row>;
  readonly loading: boolean;
  readonly more: boolean;
  readonly problem: string | null;
  readonly failures: ReadonlyArray<{ readonly project: string; readonly message: string }>;
}

export interface PagedList<Search, Row> extends Signal<PagedView<Search, Row>> {
  set(search: Partial<Search>): void;
  loadMore(): Promise<Result>;
  refresh(): void;
  close(): void;
}

export interface Rereadable {
  /** Reads the first page again and keeps the ones after it. */
  reread(): void;
  close(): void;
}

/** The lists that are open right now, so that a change made here shows in them. */
export function openLists() {
  const open = new Set<Rereadable>();
  return {
    track: <List extends Rereadable>(list: List): List => {
      open.add(list);
      return {
        ...list,
        close: () => {
          open.delete(list);
          list.close();
        },
      };
    },
    reread: () => {
      for (const list of open) list.reread();
    },
  };
}

export function openPagedList<
  Search extends { readonly query: string },
  Input extends object,
  Page extends {
    readonly nextCursors: Cursors;
    readonly errors: ReadonlyArray<{ readonly projectTitle: string; readonly message: string }>;
  },
  Row extends { readonly key: string },
>(options: {
  readonly services: Asker;
  readonly start: Search;
  /** What to ask of whom. */
  readonly targets: (
    get: Atom.AtomContext,
    search: Search,
    connected: ReadonlyArray<EnvironmentId>,
  ) => ReadonlyArray<Target<Input>>;
  readonly query: (
    target: Target<Input & { readonly cursors?: Cursors }>,
  ) => Atom.Atom<AsyncResult.AsyncResult<Page, unknown>>;
  /** Every answer so far, first pages first. */
  readonly rows: (
    pages: ReadonlyArray<readonly [EnvironmentId, Page]>,
    search: Search,
  ) => ReadonlyArray<Row>;
  readonly unreadable: string;
  /** Called with everything that was asked and what came, so that `targets` can ask somebody else next. */
  readonly learn?: (
    answers: ReadonlyArray<{
      readonly environmentId: EnvironmentId;
      readonly result: AsyncResult.AsyncResult<Page, unknown>;
    }>,
  ) => void;
  /** Everything is read again, also by those who could not before. */
  readonly forgetLearned?: () => void;
  /** Has the server drop what it remembers of the lists. Without it a list that was just read is answered from memory. */
  readonly forget?: (environmentId: EnvironmentId) => Promise<unknown>;
}): PagedList<Search, Row> & Rereadable {
  const { services, query, unreadable } = options;
  const { atoms, registry, hostLabel } = services;
  type Answered = readonly [EnvironmentId, Page];
  /** What is asked, a moment after it was typed. */
  const searchAtom = Atom.make(options.start).pipe(Atom.keepAlive);
  const pagesAtom = Atom.make<ReadonlyArray<Answered>>([]).pipe(Atom.keepAlive);
  const targetsAtom = Atom.make((get) =>
    options.targets(
      get,
      get(searchAtom),
      [...enabledEnvironmentIds(get(atoms.catalog.catalogValueAtom))].filter(
        (id) => get(atoms.presentations.connectionPhaseAtom(id)) === "connected",
      ),
    ),
  );
  const answersAtom = Atom.make((get) =>
    get(targetsAtom).map((target) => ({ target, result: get(query(target)) })),
  );

  let shown = options.start;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const state = createSignal<PagedView<Search, Row>>({
    search: shown,
    rows: [],
    loading: true,
    more: false,
    problem: null,
    failures: [],
  });
  const answered = (): ReadonlyArray<Answered> => [
    ...registry.get(answersAtom).flatMap(({ target, result }) => {
      const page = Option.getOrNull(AsyncResult.value(result));
      return page === null ? [] : [[target.environmentId, page] as const];
    }),
    ...registry.get(pagesAtom),
  ];
  /** Where each machine goes on: its newest answer counts. */
  const cursors = () =>
    [
      ...new Map(
        answered().map(([environmentId, { nextCursors }]) => [environmentId, nextCursors]),
      ),
    ].filter(([, next]) => Object.keys(next).length > 0);

  const show = () => {
    options.learn?.(
      registry
        .get(answersAtom)
        .map(({ target, result }) => ({ environmentId: target.environmentId, result })),
    );
    const answers = registry.get(answersAtom);
    const pages = answered();
    const failed = answers.flatMap(({ target: { environmentId }, result }) =>
      result._tag === "Failure"
        ? [
            {
              project: hostLabel(environmentId),
              message: errorSentence(
                Cause.squash(result.cause),
                hostLabel(environmentId),
                unreadable,
              ),
              // What it said before still stands there, and may be old.
              old: Option.isSome(AsyncResult.value(result)),
            },
          ]
        : [],
    );
    /** One machine that cannot read is no reason to doubt what the others say. */
    const aside = pages.length === 0 ? [] : failed.filter(({ old }) => !old);
    state.set(
      keep(state.get(), {
        search: shown,
        rows: keepRows(
          state.get().rows,
          options.rows(pages, registry.get(searchAtom)),
          (row) => row.key,
        ),
        loading: timer !== null || answers.some(({ result }) => result.waiting),
        more: cursors().length > 0,
        problem: failed.find((each) => !aside.includes(each))?.message ?? null,
        failures: [
          ...aside.map(({ project, message }) => ({ project, message })),
          ...pages.flatMap(([, { errors }]) =>
            errors.map(({ projectTitle, message }) => ({ project: projectTitle, message })),
          ),
        ],
      }),
    );
  };
  const reread = () => {
    for (const { target } of registry.get(answersAtom)) registry.refresh(query(target));
  };
  const stops = [answersAtom, pagesAtom].map((atom) =>
    registry.subscribe(atom as Atom.Atom<unknown>, () => queueMicrotask(show)),
  );
  show();

  return {
    get: state.get,
    subscribe: state.subscribe,
    set: (search) => {
      const typing = search.query !== undefined && search.query !== shown.query;
      shown = { ...shown, ...search };
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(
        () => {
          timer = null;
          registry.set(pagesAtom, []);
          registry.set(searchAtom, shown);
          show();
        },
        typing ? DEBOUNCE_MS : 0,
      );
      show();
    },
    loadMore: async () => {
      const targets = registry.get(targetsAtom);
      const pages = await Promise.all(
        cursors().map(async ([environmentId, next]) => {
          const target = targets.find((candidate) => candidate.environmentId === environmentId);
          if (!target) return null;
          const result = await executeAtomQuery(
            registry,
            query({ environmentId, input: { ...target.input, cursors: next } }),
            { reportFailure: false },
          );
          return result._tag === "Success" ? ([environmentId, result.value] as const) : null;
        }),
      );
      // Another search began while these were on their way.
      if (registry.get(targetsAtom) !== targets) return done;
      const found = pages.filter((page) => page !== null);
      if (found.length > 0) registry.set(pagesAtom, [...registry.get(pagesAtom), ...found]);
      return found.length === pages.length ? done : failure("More could not be loaded.");
    },
    refresh: () => {
      registry.set(pagesAtom, []);
      options.forgetLearned?.();
      const machines = registry.get(targetsAtom).map(({ environmentId }) => environmentId);
      if (options.forget) void Promise.all(machines.map(options.forget)).then(reread);
      else reread();
    },
    reread,
    close: () => {
      if (timer !== null) clearTimeout(timer);
      for (const stop of stops) stop();
    },
  };
}
