/** Ctrl+K: threads in the order of the desktop search, and every command of the action table. */
import type { Search, SearchHit } from "../../client/areas/search/types.ts";
import type { ThreadRow } from "../../client/types.ts";
import { matching } from "../matching.ts";
import { matches } from "../threads/rows.ts";
import { stateIcon, stateOf } from "../threads/state.ts";
import { age } from "../format.ts";
import type { Action, App, PickRow } from "../types.ts";
import { rememberSearch } from "./searches.ts";

/** As many as the desktop app shows before anything is typed. */
const THREADS_AT_START = 20;
/** Commands that begin with what was typed stand before the threads, but never push them away. */
const FIRST_COMMANDS = 3;
const IN_SIGHT = 10;

const NAMES =
  "section(?:Id|Title)|filePath|(?:start|end)Index|rangeLabel|(?:start|end)(?:Line|Side)|side";
const ATTRIBUTES = new RegExp(
  `(?:<?\\w+_\\w+)?(?:\\s*\\b\\w*?(?:${NAMES})="[^"]*(?:"|$))+\\s*/?>?`,
  "gu",
);
/** A comment or a citation stands in a message as a tag with attributes. A person sees which file it is about. */
export const asRead = (snippet: string): string =>
  snippet
    .replace(ATTRIBUTES, (tag) => {
      const path = /\bfilePath="([^"]+)/u.exec(tag)?.[1];
      return path === undefined ? " " : ` ${path} `;
    })
    .replace(/<\/?[a-z]+_[a-z_]+>?/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();

/** The words found, from the beginning of a word. */
const fromWord = (snippet: string) =>
  /^[\p{Ll}\p{P}]/u.test(snippet) && !snippet.startsWith("…")
    ? `…${snippet.replace(/^\S*\s+/u, "")}`
    : snippet;

function threadRow(app: App, { row, snippet, messageId }: SearchHit, query: string): PickRow {
  const state = stateOf(row, app.overview());
  return {
    key: row.key,
    icon: stateIcon(state) ?? undefined,
    title: row.title,
    enter: "open",
    bold: state.loud,
    note: row.projectTitle,
    right: snippet !== null ? fromWord(asRead(snippet)) : age(row.updatedAt, app.clock.now()),
    run: () => {
      if (query !== "") rememberSearch(app, query);
      app.openThread(row.ref, messageId === null ? {} : { find: { text: query, messageId } });
    },
  };
}

function commandRow(app: App, action: Action): PickRow {
  const possible = app.table.possible(action);
  const name = app.table.nameOf(action);
  const key = app.table.keyOf(action);
  return {
    key: action.id,
    title: name,
    right: key,
    disabled: typeof possible === "string" ? possible : null,
    ...(isSetting(action) && { enter: "open" }),
    run: () => {
      // The key is shown once. What the command itself reports takes its place.
      if (key !== "") app.say(`${name}: ${key}`);
      action.run(app);
    },
  };
}

/** The threads opened last, without the one that is open, then the rest of the list. */
function recentThreads(app: App): ReadonlyArray<ThreadRow> {
  const rows = new Map(app.overview().threads.map((row) => [row.key, row]));
  const open = app.page().places().includes("list") ? null : app.openKey();
  const visited = app.history.keys().flatMap((key) => rows.get(key) ?? []);
  const active = app.overview().threads.filter((row) => row.shelf === "active");
  return [...new Set([...visited, ...active])]
    .filter((row) => row.key !== open)
    .slice(0, THREADS_AT_START);
}

/** What is done stands before what is only set, however well the words fit. */
const isSetting = ({ id }: Action) => id.startsWith("setting.");
const inOrder = (more: ReadonlyArray<Action>, fixed: ReadonlyArray<Action>) => [
  ...more.filter((action) => !isSetting(action)),
  ...fixed,
  ...more.filter(isSetting),
];

export function openPalette(app: App, text = ""): void {
  // The names and what is possible belong to the place below the sheet and do not change while it is open.
  const usable = (action: Action) =>
    app.table.nameOf(action) !== "" && app.table.possible(action) !== false;
  const fixed = app.table.all.filter(usable);
  let more = app.table.more().filter(usable);
  let commands = inOrder(more, fixed);
  let search: Search | null = null;
  let stop = () => {};
  let known: { query: string; hits: Search | null; rows: ReadonlyArray<PickRow> } | null = null;
  let lastHits: unknown = null;
  let hasKeys = false;

  /** The commands of the project come from its machine, so they can arrive while the sheet is open. */
  const refresh = () => {
    const now = app.table.more().filter(usable);
    if (now.length === more.length && now.every(({ id }, index) => id === more[index]!.id)) return;
    more = now;
    commands = inOrder(more, fixed);
    known = null;
  };

  const rank = (query: string): ReadonlyArray<Action> =>
    matching(commands, query, (action) => [app.table.nameOf(action), ...(action.terms ?? [])]);
  const find = (query: string): ReadonlyArray<PickRow> => {
    if (search === null) {
      search = app.client.search();
      stop = search.subscribe(() => app.redraw("data"));
    }
    if (search.get().query !== query) search.set(query);
    const { hits } = search.get();
    if (known?.query === query && lastHits === hits) return known.rows;
    lastHits = hits;
    const all = rank(query);
    const ranked = all.filter((action) => !isSetting(action));
    const settings = all.filter(isSetting);
    const start = query.toLowerCase();
    const first = ranked
      .filter((action) => app.table.nameOf(action).toLowerCase().startsWith(start))
      .slice(0, FIRST_COMMANDS);
    // The machines do not know these, so they do not find them.
    const unsent = app
      .overview()
      .threads.filter((row) => row.unsent && matches(row, query, app.overview()))
      .map((row) => threadRow(app, { row, snippet: null, messageId: null }, query));
    const rows = [
      ...first.map((action) => commandRow(app, action)),
      ...unsent,
      ...hits.filter((hit) => hit.snippet === null).map((hit) => threadRow(app, hit, query)),
      ...ranked
        .filter((action) => !first.includes(action))
        .map((action) => commandRow(app, action)),
      ...settings.map((action) => commandRow(app, action)),
      ...hits.filter((hit) => hit.snippet !== null).map((hit) => threadRow(app, hit, query)),
    ];
    // The first row is what Enter takes, so it has to be one that can be taken.
    rows.sort((a, b) => Number(a.disabled != null) - Number(b.disabled != null));
    known = { query, hits: search, rows };
    return rows;
  };

  app.open({
    kind: "pick",
    title: "Threads and commands",
    text,
    placeholder: "A thread, a word in it, or a command",
    enter: "run",
    long: true,
    waits: (query) => {
      const {
        query: answered,
        hits,
        pending,
      } = search?.get() ?? { query, hits: [], pending: false };
      return answered !== query || (pending && hits.length === 0 && rank(query).length === 0);
    },
    get empty() {
      const { pending, problem } = search?.get() ?? { pending: false, problem: null };
      return pending ? "Looking in the messages" : (problem ?? "No thread and no command matches.");
    },
    get right() {
      return hasKeys ? { keys: "", label: "the keys on the right are the short way" } : undefined;
    },
    total: () => app.overview().threads.length + commands.length,
    rows: (query) => {
      refresh();
      const rows =
        query.trim() === ""
          ? [
              ...recentThreads(app).map((row) =>
                threadRow(app, { row, snippet: null, messageId: null }, ""),
              ),
              ...commands.map((action) => commandRow(app, action)),
            ]
          : find(query.trim());
      // The first rows are those in sight.
      hasKeys = rows
        .slice(0, IN_SIGHT)
        .some(({ enter, right }) => enter === undefined && right !== "");
      return rows;
    },
    closed: () => {
      stop();
      search?.close();
    },
  });
}
