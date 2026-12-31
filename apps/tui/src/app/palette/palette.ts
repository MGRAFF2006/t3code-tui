/** Ctrl+K: threads in the order of the desktop search, and every command of the action table. */
import type { Search, SearchHit } from "../../client/areas/search/types.ts";
import type { ThreadRow } from "../../client/types.ts";
import { matching, ranking } from "../matching.ts";
import { matches } from "../threads/rows.ts";
import { stateIcon, stateOf } from "../threads/state.ts";
import { age } from "../format.ts";
import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App, PickRow } from "../types.ts";
import { rememberSearch } from "./searches.ts";

/** As in the desktop app: RECENT_THREAD_LIMIT in apps/web/src/components/CommandPalette.logic.ts. */
const THREADS_AT_START = 12;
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

const isTitle = ({ snippet }: SearchHit) => snippet === null;

function threadRow(
  app: App,
  { row, snippet, messageId }: Pick<SearchHit, "row" | "snippet" | "messageId">,
  query: string,
  picked: () => void,
): PickRow {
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
      picked();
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
    ...(possible === OPEN_ALREADY && { meant: true }),
    ...(isSetting(action) && { enter: "open" }),
    run: () => {
      // The key is shown once. What the command itself reports takes its place.
      if (key !== "") app.say(`${name}: ${key}`);
      action.run(app);
    },
  };
}

/** The threads used last, on whatever device, without the one that is open. */
function recentThreads(app: App): ReadonlyArray<ThreadRow> {
  const open = openThread(app);
  return app
    .overview()
    .threads.filter((row) => row.key !== open)
    .toSorted((a, b) => b.usedAt - a.usedAt)
    .slice(0, THREADS_AT_START);
}
const openThread = (app: App) => (app.page().places().includes("list") ? null : app.openKey());

/** What is done stands before what is only set, however well the words fit. */
const isSetting = ({ id }: Action) => id.startsWith("setting.");
const inOrder = (more: ReadonlyArray<Action>, fixed: ReadonlyArray<Action>) => [
  ...more.filter((action) => !isSetting(action)),
  ...fixed,
  ...more.filter(isSetting),
];

/** Says what was looked in: T3 leaves out what an agent or a script wrote, and a machine that is away tells nothing. */
function nothing(app: App, query: string, inMessages: boolean): string {
  if (query.startsWith(">")) return "No command matches.";
  if (!inMessages)
    return "No thread and no command has this in its name. Messages are searched for longer words.";
  const away = app.overview().hosts.filter(({ phase }) => phase !== "connected");
  const names = away.length === 1 ? away[0]!.label : `${away.length} machines`;
  return [
    "No thread and no command matches.",
    "Messages that an agent or a script sent are not searched by T3.",
    away.length === 0
      ? ""
      : `${names} ${away.length === 1 ? "is" : "are"} not connected, so only the titles from there were searched.`,
  ]
    .filter(Boolean)
    .join(" ");
}

export function openPalette(app: App, text = ""): void {
  // The names and what is possible belong to the place below the sheet and do not change while it is open.
  const usable = (action: Action) =>
    app.table.nameOf(action) !== "" &&
    app.table.possible(action) !== false &&
    !(action.needsKey === true && app.table.keyOf(action) === "");
  const fixed = app.table.all.filter(usable);
  let more = app.table.more().filter(usable);
  let commands = inOrder(more, fixed);
  let search: Search | null = null;
  let stop = () => {};
  let known: { query: string; rows: ReadonlyArray<PickRow> } | null = null;
  let asked: string | null = null;
  let last: unknown = null;
  let hasKeys = false;

  /** The commands of the project come from its machine, so they can arrive while the sheet is open. */
  const refresh = () => {
    const now = app.table.more().filter(usable);
    if (now.length === more.length && now.every(({ id }, index) => id === more[index]!.id)) return;
    more = now;
    commands = inOrder(more, fixed);
    known = null;
  };

  /** What the names of commands are filled in with here. */
  const target = app.target();
  const outside = [
    target?.title,
    target?.branch,
    target?.projectTitle,
    target?.group?.name,
    target?.hostLabel,
  ].filter((words): words is string => !!words);
  const namesOf = (action: Action) => {
    const [name, ...terms] = termsOf(action);
    const own =
      typeof action.name === "function"
        ? outside.reduce((text, words) => text.replaceAll(words, ""), name)
        : name;
    return { terms: [own, ...terms] as const, ...(own !== name && { filled: name }) };
  };
  const start = () => {
    if (search !== null) return search;
    const open = openThread(app);
    search = app.client.search(open === null ? null : (app.page().thread?.() ?? null));
    stop = search.subscribe(() => app.redraw("data"));
    return search;
  };
  const termsOf = (action: Action) => [app.table.nameOf(action), ...(action.terms ?? [])] as const;
  /** Until T3's own rule is loaded, a moment after the first screen. */
  const simply = (
    query: string,
    hits: ReadonlyArray<SearchHit>,
    picked: (hit: SearchHit) => () => void,
  ) => {
    const found = matching(commands, query, termsOf);
    const begins = (action: Action) =>
      !isSetting(action) && app.table.nameOf(action).toLowerCase().startsWith(query.toLowerCase());
    const rowsOf = (some: ReadonlyArray<SearchHit>) =>
      some.map((hit) => threadRow(app, hit, query, picked(hit)));
    return [
      ...found.filter(begins).map((action) => commandRow(app, action)),
      ...rowsOf(hits.filter(isTitle)),
      ...found.filter((action) => !begins(action)).map((action) => commandRow(app, action)),
      ...rowsOf(hits.filter((hit) => !isTitle(hit))),
    ];
  };
  const find = (typed: string): ReadonlyArray<PickRow> => {
    // As in the desktop app, this asks for commands alone.
    const onlyCommands = typed.startsWith(">");
    const query = onlyCommands ? typed.slice(1).trim() : typed;
    const rank = ranking();
    const all = commands.map((item) => ({
      item,
      ...namesOf(item),
      kind: isSetting(item) ? ("setting" as const) : ("command" as const),
      danger: item.danger === true,
    }));
    const found = start();
    if (asked !== typed) {
      asked = typed;
      if (!onlyCommands) found.set(query, rank?.fits(all, query) ?? false);
    }
    const state = found.get();
    if (known?.query === typed && last === state) return known.rows;
    last = state;
    const { hits, title, query: answered } = state;
    // Hits for the words before stay until these are looked up, but their quality says nothing about these.
    const threads = onlyCommands ? [] : hits;
    const picked = (hit: SearchHit) => () => found.picked(hit.row.ref, query);
    const rows = rank
      ? rank
          .placed(all, query, threads, onlyCommands || answered !== query ? null : title)
          .map((each) =>
            each.kind === "command"
              ? commandRow(app, each.item)
              : threadRow(app, each.hit, query, picked(each.hit)),
          )
      : simply(query, threads, picked);
    // The search takes "ö" for "o". Whoever wrote the "ö" means a name that has it, before "group".
    const real = query.normalize("NFC").toLowerCase();
    const isReal = (row: PickRow) =>
      Number(` ${row.title.normalize("NFC").toLowerCase()}`.includes(` ${real}`));
    if (/\p{M}/u.test(query.normalize("NFD"))) rows.sort((a, b) => isReal(b) - isReal(a));
    // The first row is what Enter takes, so it has to be one that can be taken. Only what does the same to something
    // bigger does not go before the one that was meant: Enter then says why that is not possible.
    const verb = ({ title }: PickRow) => title.split(" ", 1)[0]!;
    const possible = rows.findIndex(({ disabled }) => disabled == null);
    const meant = new Set(
      rows
        .slice(0, Math.max(0, possible))
        .filter((row) => rows[possible]!.title.startsWith(verb(row))),
    );
    const isLast = (row: PickRow) =>
      Number(row.disabled != null && row.disabled !== OPEN_ALREADY && !meant.has(row));
    // The machines do not know threads that wait here, so they do not find them.
    const unsent = onlyCommands
      ? []
      : app
          .overview()
          .threads.filter((row) => row.unsent && matches(row, query, app.overview()))
          .map((row) => threadRow(app, { row, snippet: null, messageId: null }, query, () => {}));
    const sorted = [...unsent, ...rows]
      .toSorted((a, b) => isLast(a) - isLast(b))
      .map((row) => (meant.has(row) ? { ...row, meant: true } : row));
    known = { query: typed, rows: sorted };
    return sorted;
  };

  app.open({
    kind: "pick",
    title: "Threads and commands",
    text,
    placeholder: "A thread, a word in it, or a command",
    enter: "run",
    isPalette: true,
    long: true,
    waits: (typed) => {
      if (typed.startsWith(">") || search === null) return false;
      const { query, pending } = search.get();
      return query !== typed || (pending && known?.rows.length === 0);
    },
    emptyFor: (typed) => {
      const { pending, problem, inMessages } = search?.get() ?? { pending: false, problem: null };
      return pending
        ? "Looking in the messages"
        : (problem ?? nothing(app, typed.trim(), inMessages !== false));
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
              ...commands.filter(({ first }) => first).map((action) => commandRow(app, action)),
              ...recentThreads(app).map((row) =>
                threadRow(app, { row, snippet: null, messageId: null }, "", () => {}),
              ),
              ...commands.filter(({ first }) => !first).map((action) => commandRow(app, action)),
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
