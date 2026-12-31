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
import { ACTIVE, isWorking, PINNED, type Placed, WORKING } from "./working.ts";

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

/** What is new, the worst first. */
const NEWS = ["Failed", "Not sent", "Limited", "Interrupted", "Woke", "Not sent yet", "Done"];

/** `, 2 need you, 1 working`: how many work, and what a closed part must not hide. */
function aboutPart(
  members: ReadonlyArray<ThreadRow>,
  overview: Overview,
  open: boolean,
): ReadonlyArray<Span> {
  const states = open ? [] : members.map((row) => stateOf(row, overview));
  const calling = states.filter(({ calls }) => calls).length;
  const news = NEWS.map((words) => states.filter((state) => state.words === words)).find(
    ({ length }) => length > 0,
  );
  const working = members.filter((row) => isWorking(row, overview)).length;
  const found: ReadonlyArray<Span> = [
    ...(calling > 0
      ? [inked(`${calling} ${calling === 1 ? "needs" : "need"} you`, "needs", { bold: true })]
      : news
        ? [inked(`${news.length} ${news[0]!.words.toLowerCase()}`, news[0]!.ink)]
        : []),
    ...(working > 0 ? [inked(`${working} working`, "working")] : []),
  ];
  return found.flatMap((span) => [quiet(", "), span]);
}

/** A row above the threads of a part. Spoken, its number says what it counts. */
const partName = (name: string, threads: number, look: Look) =>
  look.plain ? `${name}, ${count(threads, "thread")}` : `${name} ${threads}`;

const PROJECT_PART = "fold:project:";
/** Whether a fold is open until somebody closes it, and stays as it was left. */
export const isKeptOpen = (key: string): boolean =>
  key === PINNED ||
  key === ACTIVE ||
  key === WORKING ||
  key.startsWith("group:") ||
  key.startsWith(PROJECT_PART);

/** The part an open thread stands in when it does not work. null: the list has no parts. */
const partOf = (row: ThreadRow, look: Look): string | null => {
  if (look.listParts === "none") return null;
  if (row.pinned) return PINNED;
  return look.listParts === "project"
    ? `${PROJECT_PART}${row.projectTitle || "No project"}`
    : ACTIVE;
};

/** The closed fold an open thread is behind. */
export function foldBefore(
  row: ThreadRow,
  look: Look,
  placed: Placed,
  closed: ReadonlySet<string>,
): string | null {
  const isApart = placed.working.some(({ key }) => key === row.key);
  const part = isApart ? WORKING : partOf(row, look);
  if (part !== null && closed.has(part)) return part;
  const group = groupKey(row);
  return group !== null && closed.has(group) ? group : null;
}

export type Look = Pick<
  Settings,
  "listColumns" | "listOrder" | "listParts" | "hiddenTags" | "plain"
>;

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

/** What stands beside the longest title and the longest project: mark, symbol, state, age and the gaps. */
const ELSE = 30;
const longest = new WeakMap<
  Overview["threads"],
  { readonly title: number; readonly place: number }
>();
/** So wide that no project is cut while there is room for it behind the titles. */
function placeWidth(overview: Overview, room: number): number {
  const { threads } = overview;
  let most = longest.get(threads);
  if (most === undefined) {
    const open = threads.filter(({ shelf }) => shelf === "active");
    most = {
      title: Math.max(0, ...open.map(({ title }) => measure(title))),
      place: Math.max(0, ...open.map((row) => measure(placeOf(row)))),
    };
    longest.set(threads, most);
  }
  return Math.max(PROJECT_AND_HOST, Math.min(most.place, room - most.title));
}

export const threadColumns = (
  overview: Overview,
  width: number,
  look: Look,
): ReadonlyArray<ColumnSpec> => {
  const hosts = showsHosts(overview, width);
  return columnsOf(look, hosts).map((column) => {
    const cells =
      column === "project" && hosts && look.listColumns.includes("machine")
        ? placeWidth(overview, width - ELSE)
        : WIDTHS[column];
    if (cells === null) return {};
    return { width: cells, ...(column === "state" && width >= ALONE_FROM && { stays: true }) };
  });
};

const placeOf = ({ projectTitle, hostLabel }: ThreadRow) =>
  `${projectTitle || "No project"} @${hostLabel}`;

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
    project: () => quiet(hosts && look.listColumns.includes("machine") ? placeOf(row) : project),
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
  const rowOf = (row: ThreadRow) => toRow(row, overview, hosts, now, ticked, look);
  const isOpen = (key: string) => filtered || !closed.has(key);
  const rest = placed.rest.filter(isFound);
  const items: Array<Item> = [];
  // Pinned ones stay on top of all parts.
  const parts = [...Map.groupBy(rest, (row) => partOf(row, look))].toSorted(
    ([a], [b]) => Number(b === PINNED) - Number(a === PINNED),
  );
  for (const [part, members] of parts) {
    if (part !== null) {
      const name =
        part === PINNED ? "Pinned" : part === ACTIVE ? "Active" : part.slice(PROJECT_PART.length);
      items.push({
        kind: "fold",
        key: part,
        label: partName(name, members.length, look),
        words: aboutPart(members, overview, isOpen(part)),
        open: isOpen(part),
        stays: true,
      });
      if (!isOpen(part)) continue;
    }
    const groups = Map.groupBy(members, groupKey);
    const begun = new Set<string>();
    for (const row of members) {
      const key = groupKey(row);
      if (key === null) {
        items.push(rowOf(row));
        continue;
      }
      if (begun.has(key)) continue;
      begun.add(key);
      const together = groups.get(key)!;
      const threads = count(together.length, "thread");
      const { name } = row.group!;
      items.push({
        kind: "fold",
        key,
        label: look.plain ? `Group ${name}, ${threads}` : name,
        words: [
          ...(look.plain ? [] : [quiet(`  ${threads}`)]),
          ...aboutPart(together, overview, isOpen(key)),
        ],
        open: isOpen(key),
        inner: true,
      });
      if (isOpen(key))
        items.push(...together.map(rowOf).map((each) => ({ ...each, title: `  ${each.title}` })));
    }
  }
  const add = (
    key: string,
    label: (number: number) => string,
    kept: ReadonlyArray<ThreadRow>,
    more = 0,
  ) => {
    if (kept.length + more === 0) return;
    const isShown = filtered || open.has(key);
    items.push({ kind: "fold", key, label: label(kept.length + more), open: isShown });
    if (isShown) items.push(...kept.map(rowOf));
  };
  const working = placed.working.filter(isFound);
  if (working.length > 0) {
    const label = partName("Working", working.length, look);
    const shownNow = isOpen(WORKING);
    items.push({ kind: "fold", key: WORKING, label, open: shownNow, ink: "working", stays: true });
    if (shownNow) items.push(...working.map(rowOf));
  } else if (
    !filtered &&
    look.listParts === "working" &&
    rest.length > 0 &&
    !rest.some((row) => (row.pinned || row.group !== null) && isWorking(row, overview))
  )
    // That no agent works is an answer. A part that is missing would be a question.
    items.push({ kind: "heading", text: `Working${unknownOf(overview)}` });
  add(HIDDEN, (number) => partName("Hidden by tags", number, look), placed.hidden.filter(isFound));
  add(SNOOZED, (number) => partName("Snoozed", number, look), shelf("snoozed"));
  const more = filtered ? 0 : older.count;
  const hasSettled = shelf("settled").length > 0;
  // Those that are still on the machine take a moment, and the line that was pressed is where somebody looks.
  const isWaiting = older.loading && open.has(SETTLED) && !hasSettled;
  add(
    SETTLED,
    (number) => `${partName("Settled", number, look)}${isWaiting ? ", loading" : ""}`,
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
