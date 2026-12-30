/** The list of pull requests and that of issues: one page, told apart by what it lists. */
import { drawList, type ColumnSpec } from "../../ui/blocks/list-draw.ts";
import {
  type Arranged,
  arrange,
  type Item,
  LIST_START,
  type ListState,
  markKey,
  move,
  page as turnList,
  reconcile,
  type Row as ListRow,
  scroll,
} from "../../ui/blocks/list.ts";
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { bold, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import type { Span } from "../../ui/types.ts";
import type { Result, Signal } from "../../client/types.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { keepFresh, readAgain } from "./reading-again.ts";
import { openViews, type Views } from "./views.ts";

interface ListView<Row, Search> {
  readonly search: Search;
  readonly rows: ReadonlyArray<Row>;
  readonly loading: boolean;
  readonly more: boolean;
  readonly problem: string | null;
  readonly failures: ReadonlyArray<{ readonly project: string; readonly message: string }>;
}
interface Source<Row, Search> extends Signal<ListView<Row, Search>> {
  readonly set: (search: Partial<Search>) => void;
  readonly loadMore: () => Promise<Result>;
  readonly refresh: () => void;
  readonly close: () => void;
}
interface Listed {
  readonly key: string;
  readonly projectTitle: string;
  readonly url: string;
}

export interface ListKind<Row extends Listed, Search extends { readonly query: string }> {
  readonly key: string;
  /** For `Action.where` and `Action.on`. */
  readonly place: string;
  readonly on: string;
  readonly title: string;
  /** `pull request` */
  readonly one: string;
  readonly columns: ReadonlyArray<ColumnSpec>;
  readonly views: Views<Search>;
  readonly start: (search: Search) => Source<Row, Search>;
  /** `open, for your review` */
  readonly words: (search: Search) => string;
  readonly item: (row: Row, now: number) => ListRow;
  readonly about: (row: Row) => ReadonlyArray<Span>;
  readonly open: (row: Row) => void;
  readonly nothing: string;
  readonly hints: ReadonlyArray<HintEntry>;
  readonly placeholder: string;
}

export interface ForgeList<Row> extends Page {
  readonly row: () => Row | null;
  readonly refresh: () => void;
  readonly views: () => void;
}

/** What the list showed last, for the next time it is opened. */
interface Memory {
  search: unknown;
  project: string | null;
  state: ListState;
}
const memories = new WeakMap<App["client"], Map<string, Memory>>();

const TYPING_MS = 300;
const MORE = "more";
const FAILURES = "failures";
const EMPTY: Arranged = { body: [], pinned: [] };

export function createListPage<Row extends Listed, Search extends { readonly query: string }>(
  app: App,
  kind: ListKind<Row, Search>,
): ForgeList<Row> {
  const all = memories.get(app.client) ?? new Map<string, Memory>();
  memories.set(app.client, all);
  const memory: Memory = all.get(kind.key) ?? {
    search: kind.views.fixed[0]!.search,
    project: null,
    state: LIST_START,
  };
  all.set(kind.key, memory);
  const source = kind.start(memory.search as Search);
  let list: Arranged = EMPTY;
  let height = 10;
  let filter: LineState | null = null;
  let typing = false;
  let later: (() => void) | null = null;
  const fresh = keepFresh(app, () => source.refresh(), source.get().loading);
  /** Projects seen so far: a filter would otherwise hide the way to the others. */
  const projects = new Set<string>();

  const rows = () => {
    const { rows: found } = source.get();
    for (const row of found) projects.add(row.projectTitle);
    return memory.project === null
      ? found
      : found.filter((row) => row.projectTitle === memory.project);
  };
  const marked = () => rows().find((row) => row.key === memory.state.mark) ?? null;
  const set = (state: ListState) => {
    memory.state = state;
    app.redraw();
  };
  const query = () => (filter ? lineText(filter).trim() : source.get().search.query);
  const search = (next: Partial<Search>) => {
    later?.();
    later = null;
    source.set(next);
    memory.search = source.get().search;
    app.redraw();
  };
  const askForge = () => {
    if (query() !== source.get().search.query) search({ query: query() } as Partial<Search>);
  };
  const refresh = () => {
    fresh.wasRead();
    source.refresh();
  };

  const showFailures = () => {
    const { failures } = source.get();
    app.open({
      kind: "text",
      title: "What could not be read",
      status: `${failures.length} in all`,
      foot: () => "^R reads everything again",
      lines: (width) =>
        failures.flatMap(({ project, message }) =>
          paragraph([bold(project), quiet(`  ${message}`)], width),
        ),
    });
  };
  const enter = () => {
    if (typing && query() !== source.get().search.query) {
      askForge();
      typing = false;
      return;
    }
    typing = false;
    const { mark } = memory.state;
    if (mark === MORE) void app.act(() => source.loadMore(), { busy: `Reading more ${kind.one}s` });
    else if (mark === FAILURES) showFailures();
    else {
      const row = marked();
      if (row) kind.open(row);
    }
    app.redraw();
  };

  const items = (): ReadonlyArray<Item> => {
    const { more, failures } = source.get();
    const now = app.clock.now();
    return [
      ...rows().map((row) => kind.item(row, now)),
      ...(more ? [{ kind: "fold" as const, key: MORE, label: "more", open: false }] : []),
      ...(failures.length > 0
        ? [
            {
              kind: "fold" as const,
              key: FAILURES,
              label: `${failures.length === 1 ? failures[0]!.project : `${failures.length} projects or machines`} could not be read`,
              open: false,
            },
          ]
        : []),
    ];
  };
  const nothingHere = (): string => {
    const { problem, loading } = source.get();
    if (loading) return "Loading";
    if (problem !== null) return problem;
    if (query() !== "" || memory.project !== null) return `No ${kind.one} matches. o shows others.`;
    return kind.nothing;
  };

  const stop = source.subscribe(() => app.redraw("data"));

  return {
    key: kind.key,
    row: marked,
    refresh,
    views: () =>
      openViews(
        app,
        kind.views,
        { search: source.get().search, project: memory.project },
        [...projects].toSorted((a, b) => a.localeCompare(b)),
        (view) => {
          memory.project = view.project;
          filter = null;
          typing = false;
          if (JSON.stringify(view.search) !== JSON.stringify(source.get().search)) {
            memory.state = LIST_START;
            search(view.search);
          }
          app.redraw();
        },
      ),
    title: () => ({
      text: kind.title,
      where: `${kind.words(source.get().search)}, ${memory.project ?? "all projects"}`,
    }),
    places: () =>
      typing ? [`${kind.place}:write`, kind.place, "write"] : [`${kind.place}:list`, kind.place],
    marked: () => (marked() ? [kind.on] : []),
    hints: () =>
      typing
        ? [
            { id: "page.enter", label: "open" },
            { id: "page.other", label: "keep the filter" },
            { keys: "↑↓", label: "move" },
            { id: "page.back", label: "clear" },
          ]
        : kind.hints,
    body: (surface, view) => {
      const { width } = surface;
      const isEmpty = rows().length === 0;
      // The bar keeps its row while the first answer is on its way.
      const isWaiting = isEmpty && source.get().loading;
      const lines = isEmpty ? paragraph(nothingHere(), width, { style: QUIET }) : [];
      lines.forEach((line, y) => surface.line(y + 1, line));
      if (isWaiting) return { above: 0, below: 0 };
      const below = isEmpty ? lines.length + 1 : 0;
      height = Math.max(1, surface.height - below);
      list = arrange(items());
      memory.state = reconcile(memory.state, list, height);
      if (list.body.length + list.pinned.length === 0) return { above: 0, below: 0 };
      const hidden = drawList(surface.sub({ x: 0, y: below, width, height }), {
        callingWords: (number) => `${number} ${number === 1 ? "needs" : "need"} you`,
        list,
        state: memory.state,
        columns: kind.columns,
        focused: view.active,
        onClick: (key) => {
          app.closeSheets();
          app.focusPage();
          set(markKey(memory.state, list, height, key));
          enter();
        },
        onWheel: (by) => set(scroll(memory.state, list, height, by)),
      });
      return { above: hidden.above, below: 0 };
    },
    status: () => {
      const { loading, rows: found, more, search: now, problem } = source.get();
      const shown = rows().length;
      const total = `${shown} of ${found.length}${more ? "+" : ""}`;
      return {
        left: typing
          ? [bold("Filter")]
          : now.query !== ""
            ? [quiet("Filter "), { text: now.query }]
            : found.length > 0
              ? [quiet(total)]
              : [],
        right: [
          ...(loading && found.length > 0 ? [quiet("Reading again")] : []),
          ...(!loading && problem !== null && found.length > 0
            ? [quiet("Not up to date, ^R")]
            : []),
          ...(!loading && (typing || now.query !== "") ? [quiet(total)] : []),
        ],
      };
    },
    line: () =>
      typing && filter
        ? {
            state: filter,
            placeholder: kind.placeholder,
            focused: true,
            change: (next) => {
              const before = query();
              filter = next;
              if (before === query()) return;
              memory.state = LIST_START;
              later?.();
              later = app.clock.later(TYPING_MS, askForge);
            },
            focus: () => {},
          }
        : null,
    foot: () => {
      const { mark } = memory.state;
      const row = marked();
      if (row) return kind.about(row);
      if (mark === MORE) return [quiet(`Enter reads older ${kind.one}s`)];
      return mark === FAILURES ? [quiet("Enter says why")] : [];
    },
    moves: {
      step: (by) => set(move(memory.state, list, height, by)),
      turn: (by) => set(turnList(memory.state, list, height, by)),
      edge: (to) => set(move(memory.state, list, height, to === "start" ? -Infinity : Infinity)),
      enter,
      copy: () => {
        const row = marked();
        if (row) app.copy(row.url, "Link");
      },
      filter: () => {
        filter ??= createLine({ text: source.get().search.query });
        typing = true;
        app.redraw();
      },
      other: () => {
        askForge();
        typing = !typing && filter !== null;
        app.redraw();
      },
    },
    goOn: () =>
      readAgain(app, source.get().problem !== null || source.get().failures.length > 0, refresh),
    back: () => {
      if (filter === null && source.get().search.query === "") return false;
      filter = null;
      typing = false;
      if (source.get().search.query !== "") search({ query: "" } as Partial<Search>);
      return true;
    },
    shown: fresh.shown,
    hidden: fresh.hidden,
    close: () => {
      fresh.hidden();
      later?.();
      stop();
      source.close();
    },
  };
}
