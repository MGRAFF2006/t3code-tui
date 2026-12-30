/**
 * What is open in a conversation. Folds and groups live in the client, which holds their entries back; long outputs,
 * plans and lists open here. While a turn works its running group is open, and closes again when it is done.
 */
import type { Entry, OpenThread, ThreadHandle } from "../../client/types.ts";
import { isLong } from "./long.ts";
import { callsOf, type EntryOf, type Item } from "./arrange.ts";
import { liveFold } from "./news.ts";
import { type Detail, readDetail } from "./words.ts";

/** Closed, a few lines, everything. */
export type Level = 0 | 1 | 2;

export interface Opens {
  readonly level: (entry: Entry) => Level;
  readonly setLevel: (key: string, level: Level) => void;
  /** What was loaded. undefined while it is on its way, null when there is nothing. */
  readonly detail: (key: string) => Detail | null | undefined;
  /** Loads the text behind an entry, again after it changed. */
  readonly want: (entry: Entry) => void;
  readonly agentsOpen: (key: string, active: number) => boolean;
  readonly setAgents: (key: string, open: boolean) => void;
  /** Counts up whenever something here changed, so drawn blocks know they are old. */
  readonly version: (key: string) => number;
  readonly changes: () => number;
  readonly toggle: (key: string) => void;
  /** Opens a whole turn with all its calls, or closes it. */
  readonly toggleTurn: (runId: Entry["runId"]) => void;
  readonly isTurnOpen: (entries: ReadonlyArray<Entry>, runId: Entry["runId"]) => boolean;
  /** When the last call of a group ended. null while one runs, undefined when the group never was open. */
  readonly lastEnd: (entry: EntryOf<"work">) => number | null | undefined;
  /** After every change of the thread. `reading` is the entry somebody has the bar on, if they are reading. */
  readonly tend: (thread: OpenThread, reading: Entry | null) => void;
}

type Work = EntryOf<"work">;
/** The key of a group changes with its state, its start does not. */
const groupId = (entry: Work) => `${entry.runId}:${entry.startedAt}`;

export function createOpens(
  handle: Pick<ThreadHandle, "toggle" | "detail">,
  changed: () => void,
): Opens {
  const levels = new Map<string, Level>();
  const details = new Map<string, { readonly revision: string; readonly detail: Detail | null }>();
  const loading = new Set<string>();
  const versions = new Map<string, number>();
  const agents = new Map<string, boolean>();
  /** Groups the page opened by itself, and those the person closed. */
  const opened = new Set<string>();
  const refused = new Set<string>();
  /** Folds this page opened to show the agents in them. */
  const openedFolds = new Set<string>();
  /** Answers change what a notice holds, but T3 does not say so. */
  let answered = 0;
  let waiting = 0;
  const lastEnds = new Map<string, number | null>();
  /** Asked for and not there yet, so nothing is asked for twice. */
  const asked = new Map<string, boolean>();
  let turn: { readonly runId: Entry["runId"]; readonly open: boolean } | null = null;
  let before: ReadonlyArray<Entry> = [];

  let changes = 0;
  const touch = (key: string) => {
    changes += 1;
    versions.set(key, (versions.get(key) ?? 0) + 1);
  };
  const ask = (key: string, open: boolean) => {
    if (asked.get(key) === open) return;
    asked.set(key, open);
    handle.toggle(key);
  };
  const openable = (entry: Entry): entry is Work | EntryOf<"fold"> | EntryOf<"subagents"> =>
    entry.kind === "work" || entry.kind === "fold" || entry.kind === "subagents";

  return {
    level: (entry) => {
      const known = levels.get(entry.key);
      if (known !== undefined) return known;
      // Why something failed is worth two lines without being asked.
      if (entry.kind === "tool") return entry.state === "failed" ? 1 : 0;
      return entry.kind === "setup" && entry.state !== "done" ? 2 : 0;
    },
    setLevel: (key, level) => {
      levels.set(key, level);
      touch(key);
      changed();
    },
    detail: (key) => {
      const known = details.get(key);
      return known === undefined ? undefined : known.detail;
    },
    want: (entry) => {
      const { key } = entry;
      const revision = `${entry.revision}:${entry.kind === "notice" ? answered : ""}`;
      if (loading.has(key) || details.get(key)?.revision === revision) return;
      loading.add(key);
      void handle.detail(key).then((raw) => {
        loading.delete(key);
        // A connection that dropped must not take away what was there.
        if (raw !== null || !details.get(key)?.detail)
          details.set(key, { revision, detail: readDetail(entry, raw) });
        touch(key);
        changed();
      });
    },
    agentsOpen: (key, active) => agents.get(key) ?? active > 0,
    setAgents: (key, open) => {
      agents.set(key, open);
      touch(key);
      changed();
    },
    version: (key) => versions.get(key) ?? 0,
    changes: () => changes,
    lastEnd: (entry) => lastEnds.get(groupId(entry)),
    toggle: (key) => {
      const entry = before.find((each) => each.key === key);
      if (entry?.kind === "work") {
        const id = groupId(entry);
        opened.delete(id);
        if (entry.open) refused.add(id);
        else refused.delete(id);
      }
      turn = null;
      openedFolds.delete(key);
      asked.delete(key);
      handle.toggle(key);
    },
    toggleTurn: (runId) => {
      const own = before.filter((entry) => entry.runId === runId && openable(entry));
      const open = own.some((entry) => openable(entry) && !entry.open);
      turn = { runId, open };
      asked.clear();
      for (const entry of own)
        if (openable(entry) && entry.open !== open) {
          if (entry.kind === "work") {
            opened.delete(groupId(entry));
            refused[open ? "delete" : "add"](groupId(entry));
          }
          ask(entry.key, open);
        }
    },
    isTurnOpen: (entries, runId) => {
      const own = entries.filter((entry) => entry.runId === runId && openable(entry));
      return own.length > 0 && own.every((entry) => openable(entry) && entry.open);
    },
    tend: (thread, reading) => {
      const { entries, running, requests } = thread;
      if (requests.length < waiting) {
        answered += 1;
        changes += 1;
      }
      waiting = requests.length;
      const live = liveFold(entries, running);
      const had = new Map(before.map((entry) => [entry.key, entry]));
      for (const [index, entry] of entries.entries()) {
        if (!openable(entry)) continue;
        if (asked.get(entry.key) === entry.open) asked.delete(entry.key);
        if (entry.kind === "subagents") {
          if (!entry.open) ask(entry.key, true);
          continue;
        }
        // Opening a turn brings its groups, and they are to be open too.
        if (turn?.open && entry.runId === turn.runId && !entry.open && entry !== live) {
          ask(entry.key, true);
          continue;
        }
        if (entry.kind === "fold") {
          if (entry === live) {
            // T3 shows subagents of a running turn only behind this fold.
            if (entry.agents && !entry.open) {
              openedFolds.add(entry.key);
              ask(entry.key, true);
            }
            continue;
          }
          if (openedFolds.delete(entry.key) && entry.open && reading?.runId !== entry.runId) {
            ask(entry.key, false);
            continue;
          }
          const was = had.get(entry.key);
          const ended = was?.kind === "fold" && was.label !== entry.label && !entry.open;
          const inside =
            reading !== null &&
            reading.runId === entry.runId &&
            !entries.some((each) => each.key === reading.key);
          // The turn ended under somebody who reads in it.
          if (inside && (ended || was === undefined)) ask(entry.key, true);
          continue;
        }
        const id = groupId(entry);
        const ends = callsOf(entries, index).map((call) => ("endedAt" in call ? call.endedAt : 0));
        if (ends.length > 0)
          lastEnds.set(id, ends.includes(null) ? null : Math.max(...ends.map(Number)));
        // While it waits for the person nothing runs.
        if (entry.state === "running" && requests.length === 0) {
          if (!entry.open && !refused.has(id)) {
            opened.add(id);
            ask(entry.key, true);
          }
        } else if (entry.open && opened.has(id)) {
          const isRead =
            reading !== null &&
            (reading.key === entry.key ||
              callsOf(entries, index).some(({ key }) => key === reading.key));
          if (!isRead) {
            opened.delete(id);
            ask(entry.key, false);
          }
        }
      }
      before = entries;
    },
  };
}

export interface Openable {
  readonly open: boolean;
  readonly run: () => void;
}

/** What Enter opens or closes on an item here, or null when it does something else or nothing. */
export function openableOf(item: Item, opens: Opens): Openable | null {
  if (item.kind === "group") {
    const { key, open } = item.entry;
    return { open, run: () => opens.toggle(key) };
  }
  if (item.kind === "agents")
    return { open: item.open, run: () => opens.setAgents(item.key, !item.open) };
  if (item.kind === "changes") return null;
  if (item.kind !== "entry") return null;
  const { entry } = item;
  if (entry.kind === "fold") return { open: entry.open, run: () => opens.toggle(entry.key) };
  const level = opens.level(entry);
  const flip = (): Openable => ({
    open: level > 0,
    run: () => opens.setLevel(entry.key, level > 0 ? 0 : 2),
  });
  if (entry.kind === "tasks" || entry.kind === "plan" || entry.kind === "setup") return flip();
  if (entry.kind === "message" && entry.from !== "agent" && isLong(entry.text)) return flip();
  if (entry.kind === "tool" && entry.more) {
    const next = nextLevel(entry, level, opens.detail(entry.key));
    return { open: next === 0, run: () => opens.setLevel(entry.key, next) };
  }
  if ((entry.kind === "thought" || entry.kind === "error" || entry.kind === "notice") && entry.more)
    return flip();
  return null;
}

/** How many lines of an output stand there before all of it is asked for. */
export const FEW = 8;

/** Steps that would show nothing new are left out. */
function nextLevel(entry: EntryOf<"tool">, level: Level, detail: Detail | null | undefined): Level {
  if (level === 2) return 0;
  const lines = detail?.output.length ?? Infinity;
  if (level === 1)
    return entry.state === "failed" && lines <= 2
      ? 0
      : lines <= FEW && entry.state !== "failed"
        ? 0
        : 2;
  return 1;
}
