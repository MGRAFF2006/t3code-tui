/** The rows of the thread list, with the folds for snoozed and settled threads. */
import type { ColumnSpec } from "../../ui/blocks/list-draw.ts";
import type { Item, Row } from "../../ui/blocks/list.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import type { Span } from "../../ui/types.ts";
import type { Host, Overview, ThreadRow } from "../../client/types.ts";
import type { OlderSettled } from "../../client/areas/settled/types.ts";
import { measure } from "../../ui/text/cells.ts";
import { age, count, moment } from "../format.ts";
import type { ListColumn, Settings } from "../settings.ts";
import { stateIcon, stateOf, type ThreadState } from "./state.ts";
import { isAway } from "./steady.ts";
import { isWorking, type Placed, WORKING } from "./working.ts";

const WORDS = 16;
const PROJECT = 14;
/** `#1234 merged` */
const PULL = 13;
const PROJECT_AND_HOST = 20;
/** A list this wide has the window to itself, where the state in words says more than the project. */
const ALONE_FROM = 60;
/** From here there is room for the machine behind the project. */
const HOST_FROM = 72;

export const HIDDEN = "fold:hidden";
export const SNOOZED = "fold:snoozed";
export const SETTLED = "fold:settled";
export const OLDER = "fold:older";

/** A group can have threads among the pinned and the other ones, and stands in both places then. */
export const groupKey = ({ group, pinned }: Pick<ThreadRow, "group" | "pinned">) =>
  group ? `group:${pinned ? "pinned" : "active"}:${group.id}` : null;

/** `3 threads, 1 needs you`: what a closed group must not hide. */
function groupWords(members: ReadonlyArray<ThreadRow>, overview: Overview): string {
  const states = members.map((row) => stateOf(row, overview));
  const calling = states.filter(({ calls }) => calls).length;
  const loud = states.find((state) => state.loud);
  const working = states.some(({ symbol }) => symbol === "working");
  const more =
    calling > 0
      ? `${calling} ${calling === 1 ? "needs" : "need"} you`
      : working
        ? "working"
        : (loud?.words.toLowerCase() ?? "");
  return [count(members.length, "thread"), more].filter(Boolean).join(", ");
}

export type Look = Pick<Settings, "listColumns" | "listOrder" | "listParts" | "hiddenTags">;

export interface Shown {
  readonly look: Look;
  readonly placed: Placed;
  readonly query: string;
  readonly open: ReadonlySet<string>;
  readonly older: OlderSettled;
  readonly ticked: ReadonlySet<string>;
  /** Groups that are closed. */
  readonly closed: ReadonlySet<string>;
  readonly width: number;
  readonly now: number;
}

const connected = (hosts: ReadonlyArray<Host>) =>
  hosts.filter((host) => host.phase === "connected").length;
const showsHosts = ({ hosts }: Overview, width: number) =>
  width >= HOST_FROM && connected(hosts) > 1;

/** The machine stands behind its project, and has a column of its own only without it. */
const columnsOf = (look: Look, hosts: boolean): ReadonlyArray<ListColumn> =>
  look.listColumns.filter(
    (column) => column !== "machine" || (hosts && !look.listColumns.includes("project")),
  );
const WIDTHS: Readonly<Record<ListColumn, number | null>> = {
  state: WORDS,
  project: PROJECT,
  machine: PROJECT,
  branch: PROJECT_AND_HOST,
  pull: PULL,
  model: PROJECT,
  age: null,
};

export const threadColumns = (
  overview: Overview,
  width: number,
  look: Look,
): ReadonlyArray<ColumnSpec> => {
  const hosts = showsHosts(overview, width);
  return columnsOf(look, hosts).map((column) => {
    const cells =
      column === "project" && hosts && look.listColumns.includes("machine")
        ? PROJECT_AND_HOST
        : WIDTHS[column];
    if (cells === null) return {};
    return { width: cells, ...(column === "state" && width >= ALONE_FROM && { stays: true }) };
  });
};

const TICK: Span = { text: "+", style: { ink: "accent", bold: true } };

/** What a row was made from, and the row. After a change of one thread the others are still right. */
interface Made {
  readonly state: ThreadState;
  readonly look: Look;
  readonly hosts: boolean;
  readonly isTicked: boolean;
  readonly since: string;
  readonly row: Row;
}
const made = new WeakMap<ThreadRow, Made>();

function toRow(
  row: ThreadRow,
  overview: Overview,
  hosts: boolean,
  now: number,
  ticked: ReadonlySet<string>,
  look: Look,
): Row {
  const state = stateOf(row, overview);
  const isTicked = ticked.has(row.key);
  const since = age(row.updatedAt, now);
  const known = made.get(row);
  if (
    known?.state === state &&
    known.look === look &&
    known.hosts === hosts &&
    known.isTicked === isTicked &&
    known.since === since
  )
    return known.row;
  const project = row.projectTitle || "No project";
  const words: Readonly<Record<ListColumn, () => Span>> = {
    state: () => inked(state.words, state.ink),
    project: () =>
      quiet(
        hosts && look.listColumns.includes("machine") ? `${project} @${row.hostLabel}` : project,
      ),
    machine: () => quiet(row.hostLabel),
    branch: () => quiet(row.branch ?? ""),
    pull: () => quiet(row.pullRequest ? `#${row.pullRequest.number} ${row.pullRequest.state}` : ""),
    model: () => quiet(row.modelLabel),
    age: () => quiet(since),
  };
  const drawn: Row = {
    kind: "row",
    key: row.key,
    icon: isTicked ? TICK : stateIcon(state),
    title: row.title || "Untitled",
    calls: state.calls,
    tone: state.loud ? "loud" : "quiet",
    columns: columnsOf(look, hosts).map((column) => words[column]()),
  };
  made.set(row, { state, look, hosts, isTicked, since, row: drawn });
  return drawn;
}

const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word has to be somewhere in the title, project, machine, branch or state. */
export function matches(row: ThreadRow, query: string, overview: Overview): boolean {
  const words = wordsOf(query);
  if (words.length === 0) return true;
  const text = textOf(row, stateOf(row, overview).words);
  return words.every((word) => text.includes(word));
}

/** The filter looks at every thread for each letter and in every frame, and folding the letters is most of the work. */
const texts = new WeakMap<ThreadRow, { readonly state: string; readonly text: string }>();
function textOf(row: ThreadRow, state: string): string {
  const known = texts.get(row);
  if (known?.state === state) return known.text;
  const text = fold(
    [
      row.title,
      row.projectTitle,
      row.hostLabel,
      row.branch ?? "",
      state,
      row.group?.name ?? "",
      ...row.tags.map((tag) => `#${tag}`),
    ].join(" "),
  );
  texts.set(row, { state, text });
  return text;
}
let split: { readonly query: string; readonly words: ReadonlyArray<string> } = {
  query: "",
  words: [],
};
const wordsOf = (query: string): ReadonlyArray<string> => {
  if (split.query !== query) split = { query, words: fold(query).split(/\s+/u).filter(Boolean) };
  return split.words;
};

/** ` 0`, or whose threads nobody can know about now. */
function unknownOf({ hosts, threads }: Overview): string {
  const away = hosts.filter(
    ({ environmentId, phase }) =>
      phase !== "connected" &&
      threads.some(({ ref, shelf }) => shelf === "active" && ref.environmentId === environmentId),
  );
  const [first, ...others] = away;
  if (!first) return " 0";
  return `, nothing known of ${others.length === 0 ? first.label : count(away.length, "machine")}`;
}

export function threadItems(overview: Overview, shown: Shown): ReadonlyArray<Item> {
  const { query, open, closed, older, width, now, ticked, look, placed } = shown;
  const filtered = query.trim() !== "";
  const hosts = showsHosts(overview, width);
  const isFound = (row: ThreadRow) => !filtered || matches(row, query, overview);
  const shelf = (name: ThreadRow["shelf"]) =>
    overview.threads.filter((row) => row.shelf === name && isFound(row));
  /** Pinned ones stay on top of all parts. */
  const partOf = (row: ThreadRow): string =>
    row.pinned || look.listParts !== "project" ? "" : row.projectTitle || "No project";
  const rest = [...Map.groupBy(placed.rest.filter(isFound), partOf)]
    .toSorted(([a], [b]) => Number(a !== "") - Number(b !== ""))
    .flatMap(([, members]) => members);
  const items: Array<Item> = [];
  let group: string | null = null;
  let part = "";
  for (const row of rest) {
    if (partOf(row) !== part) {
      part = partOf(row);
      group = null;
      items.push({ kind: "heading", text: part });
    }
    const mark = row.group;
    const key = mark && groupKey(row);
    if (key !== null && key !== group) {
      const members = rest.filter(
        (each) => each.group && groupKey(each) === key && partOf(each) === part,
      );
      const isOpen = filtered || !closed.has(key);
      items.push({
        kind: "fold",
        key,
        label: isOpen ? mark!.name : `${mark!.name}, ${groupWords(members, overview)}`,
        open: isOpen,
      });
    }
    // What stands below a group and is none of it needs a line between, or it would look like a part of it.
    if (key === null && group !== null) items.push({ kind: "heading", text: "" });
    group = key;
    if (key !== null && !filtered && closed.has(key)) continue;
    const shownRow = toRow(row, overview, hosts, now, ticked, look);
    items.push(key === null ? shownRow : { ...shownRow, title: `  ${shownRow.title}` });
  }
  const add = (
    key: string,
    label: (number: number) => string,
    kept: ReadonlyArray<ThreadRow>,
    more = 0,
  ) => {
    if (kept.length + more === 0) return;
    const isOpen = filtered || open.has(key);
    items.push({ kind: "fold", key, label: label(kept.length + more), open: isOpen });
    if (isOpen) items.push(...kept.map((row) => toRow(row, overview, hosts, now, ticked, look)));
  };
  const working = placed.working.filter(isFound);
  if (working.length > 0) {
    const isOpen = filtered || !closed.has(WORKING);
    const label = `Working ${working.length}`;
    items.push({ kind: "fold", key: WORKING, label, open: isOpen, ink: "working" });
    if (isOpen) items.push(...working.map((row) => toRow(row, overview, hosts, now, ticked, look)));
  } else if (
    !filtered &&
    look.listParts === "working" &&
    rest.length > 0 &&
    !rest.some((row) => (row.pinned || row.group !== null) && isWorking(row, overview))
  )
    // That no agent works is an answer. A part that is missing would be a question.
    items.push({ kind: "heading", text: `Working${unknownOf(overview)}` });
  add(HIDDEN, (number) => `Hidden by tags ${number}`, placed.hidden.filter(isFound));
  add(SNOOZED, (number) => `Snoozed ${number}`, shelf("snoozed"));
  const more = filtered ? 0 : older.count;
  const hasSettled = shelf("settled").length > 0;
  // Those that are still on the machine take a moment, and the line that was pressed is where somebody looks.
  const isWaiting = older.loading && open.has(SETTLED) && !hasSettled;
  add(
    SETTLED,
    (number) => `Settled ${number}${isWaiting ? ", loading" : ""}`,
    shelf("settled"),
    more,
  );
  if (filtered && older.count > 0)
    items.push({
      kind: "heading",
      text: `^K finds ${count(older.count, "older settled thread")} too`,
    });
  if (more > 0 && open.has(SETTLED) && !(older.loading && !hasSettled))
    items.push({
      kind: "fold",
      key: OLDER,
      label: older.loading ? "Loading" : `${count(more, "older thread")}, Enter loads more`,
      open: false,
    });
  return items;
}

/** One sentence about the marked row: where it is, why it has its symbol, and what helps to tell it apart. */
export function aboutThread(
  row: ThreadRow,
  overview: Overview,
  now: number,
  width: number,
): ReadonlyArray<Span> {
  const state = stateOf(row, overview);
  const host = overview.hosts.find((each) => each.environmentId === row.ref.environmentId);
  const parts: Array<Span> = [
    { text: row.projectTitle || "No project" },
    ...(connected(overview.hosts) > 1 ? [quiet(` @${row.hostLabel}`)] : []),
  ];
  if (row.paused && state.words === "Paused") parts.push(quiet("  Paused, message queued"));
  else if (state.words !== "") parts.push(inked(`  ${state.words}`, state.ink));
  if (row.shelf === "snoozed")
    parts.push(
      inked(
        row.snoozedUntil === null ? "  Snoozed" : `  Wakes ${moment(row.snoozedUntil, now)}`,
        "woke",
      ),
    );
  else if (row.shelf === "settled") parts.push(quiet("  Settled"));
  if (host && isAway(overview, row) && host.problem) {
    // Whole sentences: the first says what is wrong, the next what helps, if there is room for it.
    const used = parts.reduce((sum, { text }) => sum + measure(text), 0);
    const sentences = host.problem.match(/[^.]+(?:\.|$)/gu) ?? [];
    let words = "";
    for (const sentence of sentences)
      if (words === "" || used + 4 + measure(words + sentence) < width) words += sentence;
      else break;
    parts.push(quiet(`  ${words.trim()}`));
  }
  if (!isAway(overview, row) && row.modelLabel && width > 60)
    parts.push(quiet(`  ${row.modelLabel}`));
  if (host?.phase === "connected" && row.branch) parts.push(quiet(`  ${row.branch}`));
  if (row.pinned) parts.push(quiet("  Pinned"));
  if (row.tags.length > 0) parts.push(quiet(`  ${row.tags.map((tag) => `#${tag}`).join(" ")}`));
  return parts;
}
