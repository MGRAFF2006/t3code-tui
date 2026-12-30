/** The rows of the thread list, with the folds for snoozed and settled threads. */
import type { ColumnSpec } from "../../ui/blocks/list-draw.ts";
import type { Item, Row } from "../../ui/blocks/list.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import type { Span } from "../../ui/types.ts";
import type { Host, Overview, ThreadRow } from "../../client/types.ts";
import type { OlderSettled } from "../../client/areas/settled/types.ts";
import { measure } from "../../ui/text/cells.ts";
import { age, count, moment } from "../format.ts";
import { stateIcon, stateOf } from "./state.ts";
import { isAway } from "./steady.ts";
import { isWorking, type Placed, WORKING } from "./working.ts";

const WORDS = 16;
const PROJECT = 14;
const PROJECT_AND_HOST = 20;
/** From here there is room for the machine behind the project. */
const HOST_FROM = 72;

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

export interface Shown {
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

export const threadColumns = (overview: Overview, width: number): ReadonlyArray<ColumnSpec> => [
  { width: WORDS },
  { width: showsHosts(overview, width) ? PROJECT_AND_HOST : PROJECT },
  {},
];

const TICK: Span = { text: "+", style: { ink: "accent", bold: true } };

function toRow(
  row: ThreadRow,
  overview: Overview,
  hosts: boolean,
  now: number,
  ticked: ReadonlySet<string>,
): Row {
  const state = stateOf(row, overview);
  const project = row.projectTitle || "No project";
  return {
    kind: "row",
    key: row.key,
    icon: ticked.has(row.key) ? TICK : stateIcon(state),
    title: row.title || "Untitled",
    calls: state.calls,
    tone: state.loud ? "loud" : "quiet",
    columns: [
      inked(state.words, state.ink),
      quiet(hosts ? `${project} @${row.hostLabel}` : project),
      quiet(age(row.updatedAt, now)),
    ],
  };
}

const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word has to be somewhere in the title, project, machine, branch or state. */
export function matches(row: ThreadRow, query: string, overview: Overview): boolean {
  const words = fold(query).split(/\s+/u).filter(Boolean);
  if (words.length === 0) return true;
  const text = fold(
    [
      row.title,
      row.projectTitle,
      row.hostLabel,
      row.branch ?? "",
      stateOf(row, overview).words,
      row.group?.name ?? "",
      ...row.tags.map((tag) => `#${tag}`),
    ].join(" "),
  );
  return words.every((word) => text.includes(word));
}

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
  const { query, open, closed, older, width, now, ticked, placed } = shown;
  const filtered = query.trim() !== "";
  const hosts = showsHosts(overview, width);
  const rows = overview.threads.filter((row) => !filtered || matches(row, query, overview));
  const shelf = (name: ThreadRow["shelf"]) => rows.filter((row) => row.shelf === name);
  const isFound = (row: ThreadRow) => !filtered || matches(row, query, overview);
  const rest = placed.rest.filter(isFound);
  const items: Array<Item> = [];
  let group: string | null = null;
  for (const row of rest) {
    const mark = row.group;
    const key = mark && groupKey(row);
    if (key !== null && key !== group) {
      const members = rest.filter((each) => each.group && groupKey(each) === key);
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
    const shownRow = toRow(row, overview, hosts, now, ticked);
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
    if (isOpen) items.push(...kept.map((row) => toRow(row, overview, hosts, now, ticked)));
  };
  const working = placed.working.filter(isFound);
  if (working.length > 0) {
    const isOpen = filtered || !closed.has(WORKING);
    const label = `Working ${working.length}`;
    items.push({ kind: "fold", key: WORKING, label, open: isOpen, ink: "working" });
    if (isOpen) items.push(...working.map((row) => toRow(row, overview, hosts, now, ticked)));
  } else if (
    !filtered &&
    rest.length > 0 &&
    !rest.some((row) => (row.pinned || row.group !== null) && isWorking(row, overview))
  )
    // That no agent works is an answer. A part that is missing would be a question.
    items.push({ kind: "heading", text: `Working${unknownOf(overview)}` });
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
