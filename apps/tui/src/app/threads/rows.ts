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

const WORDS = 16;
const PROJECT = 14;
const PROJECT_AND_HOST = 20;
/** From here there is room for the machine behind the project. */
const HOST_FROM = 72;

export const SNOOZED = "fold:snoozed";
export const SETTLED = "fold:settled";
export const OLDER = "fold:older";

export interface Shown {
  readonly query: string;
  readonly open: ReadonlySet<string>;
  readonly older: OlderSettled;
  readonly ticked: ReadonlySet<string>;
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
    ].join(" "),
  );
  return words.every((word) => text.includes(word));
}

export function threadItems(overview: Overview, shown: Shown): ReadonlyArray<Item> {
  const { query, open, older, width, now, ticked } = shown;
  const filtered = query.trim() !== "";
  const hosts = showsHosts(overview, width);
  const rows = overview.threads.filter((row) => !filtered || matches(row, query, overview));
  const shelf = (name: ThreadRow["shelf"]) => rows.filter((row) => row.shelf === name);
  const items: Array<Item> = shelf("active").map((row) => toRow(row, overview, hosts, now, ticked));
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
  add(SNOOZED, (number) => `${number} snoozed`, shelf("snoozed"));
  const more = filtered ? 0 : older.count;
  add(SETTLED, (number) => `${number} settled`, shelf("settled"), more);
  if (filtered && older.count > 0)
    items.push({
      kind: "heading",
      text: `^K finds ${count(older.count, "older settled thread")} too`,
    });
  if (more > 0 && open.has(SETTLED))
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
  return parts;
}
