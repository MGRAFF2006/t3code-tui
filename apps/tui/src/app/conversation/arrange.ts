/** Puts the entries of a thread in the order and the groups of the design. Pure: what is open comes from outside. */
import type { Attachment, Entry } from "../../client/types.ts";

export type EntryOf<K extends Entry["kind"]> = Extract<Entry, { kind: K }>;
export type Tool = EntryOf<"tool">;
export type Holder = EntryOf<"message" | "queued" | "unconfirmed">;
export type Subagent = EntryOf<"subagent">;

interface ItemBase {
  readonly key: string;
  /** Without the empty row before it. */
  readonly tight?: boolean;
  /** The header it stands under. The bar on the header covers it too. */
  readonly parent?: string;
}

export type Item = ItemBase &
  (
    | {
        readonly kind: "entry";
        readonly entry: Entry;
        /** When the turn behind a fold came to its end. The fold itself only knows when it began. */
        readonly endedAt?: number;
      }
    | {
        readonly kind: "group";
        readonly entry: EntryOf<"work">;
        /** The calls below it, once it is open. */
        readonly calls: ReadonlyArray<Entry>;
      }
    | {
        readonly kind: "agents";
        readonly agents: ReadonlyArray<Subagent>;
        readonly active: number;
        readonly total: number;
        readonly open: boolean;
      }
    | { readonly kind: "changes"; readonly entry: EntryOf<"changes">; readonly latest: boolean }
    /** A file that hangs on the message above it. */
    | {
        readonly kind: "attachment";
        readonly entry: Holder;
        readonly file: Attachment;
        readonly number: number;
      }
    /** Everything below it came after the last visit. */
    | { readonly kind: "new"; readonly since: number }
    | { readonly kind: "earlier" }
  );

export interface ArrangeOptions {
  readonly running: boolean;
  /** Later entries are new, or null when nothing is. */
  readonly newSince: number | null;
  readonly loadingEarlier: boolean;
  readonly agentsOpen: (key: string, active: number) => boolean;
  /** What a request that waits already says above the box. */
  readonly asked: ReadonlyArray<string>;
}

export const waits = (entry: Entry) => entry.kind === "queued" || entry.kind === "unconfirmed";
const startsTurn = (entry: Entry) =>
  entry.kind === "message" && entry.from !== "agent" && !entry.steered;

/** While a turn runs T3 already has a line for its fold. Nothing is folded then, so it is not drawn. */
export function liveFold(entries: ReadonlyArray<Entry>, running: boolean): EntryOf<"fold"> | null {
  if (!running) return null;
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]!;
    if (entry.kind === "fold") return entry;
    if (startsTurn(entry)) return null;
  }
  return null;
}

/** The calls that follow the open group at this place. */
export function callsOf(entries: ReadonlyArray<Entry>, group: number): Array<Entry> {
  const calls: Array<Entry> = [];
  for (let at = group + 1; at < entries.length; at += 1) {
    const next = entries[at]!;
    if (!("grouped" in next && next.grouped)) break;
    calls.push(next);
  }
  return calls;
}

/** The newest moment of every turn. */
function endsOf(entries: ReadonlyArray<Entry>): ReadonlyMap<Entry["runId"], number> {
  const ends = new Map<Entry["runId"], number>();
  for (const { runId, at } of entries)
    if (runId !== null) ends.set(runId, Math.max(at, ends.get(runId) ?? 0));
  return ends;
}

const newerThan = (since: number) => (entry: Entry) =>
  entry.at > since && !waits(entry) && !(entry.kind === "message" && entry.from === "you");

/** Where "New since you left" stands: above the fold of a turn, never inside it. */
export function firstNew(entries: ReadonlyArray<Entry>, since: number | null): string | null {
  if (since === null) return null;
  const index = entries.findIndex(newerThan(since));
  // Above everything it would say nothing.
  if (index <= 0) return null;
  const { runId } = entries[index]!;
  const fold = entries.findLast(
    (entry, at) => at < index && entry.kind === "fold" && entry.runId === runId,
  );
  if (fold) return fold.key;
  let at = index;
  while (at > 0 && "grouped" in entries[at]! && (entries[at] as Tool).grouped) at -= 1;
  return entries[at]!.key;
}

const repeats = (text: string, asked: ReadonlyArray<string>) => {
  const start = text.replace(/…$/u, "");
  return start !== "" && asked.some((each) => each.startsWith(start) || start.startsWith(each));
};

export function arrange(
  entries: ReadonlyArray<Entry>,
  options: ArrangeOptions,
): ReadonlyArray<Item> {
  const { running, asked, newSince, agentsOpen } = options;
  const live = liveFold(entries, running);
  const marker = firstNew(entries, newSince);
  const latestChanges = entries.findLast((entry) => entry.kind === "changes");
  const folds = new Map(
    entries.flatMap((entry) => (entry.kind === "fold" ? [[entry.runId, entry] as const] : [])),
  );
  const ends = endsOf(entries);
  const items: Array<Item> = [];
  if (options.loadingEarlier) items.push({ kind: "earlier", key: "earlier" });
  let groupKey: string | null = null;

  const agentsOf = (own: ReadonlyArray<Subagent>, counts: EntryOf<"fold">["agents"]) => {
    const key = `agents:${own[0]?.key ?? live?.key}`;
    const active = Math.max(
      own.filter(({ state }) => state === "running").length,
      counts?.active ?? 0,
    );
    const open = own.length > 0 && agentsOpen(key, active);
    items.push({
      kind: "agents",
      key,
      agents: own,
      active,
      total: Math.max(own.length, counts?.total ?? 0),
      open,
    });
    if (open)
      for (const entry of own)
        items.push({ kind: "entry", key: entry.key, entry, tight: true, parent: key });
  };

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    const { key } = entry;
    if (key === marker) items.push({ kind: "new", key: "new", since: newSince! });
    if (!("grouped" in entry && entry.grouped)) groupKey = null;
    switch (entry.kind) {
      case "fold":
        if (entry !== live)
          items.push({
            kind: "entry",
            key,
            entry,
            endedAt: Math.max(entry.at, ends.get(entry.runId) ?? 0),
          });
        else if (entry.agents && entry.agents.total > 0) {
          const own = entries.filter(
            (each): each is Subagent => each.kind === "subagent" && each.runId === entry.runId,
          );
          if (own.length === 0) agentsOf([], entry.agents);
        }
        break;
      case "work": {
        groupKey = key;
        items.push({ kind: "group", key, entry, calls: callsOf(entries, index) });
        break;
      }
      case "subagent": {
        const own: Array<Subagent> = [entry];
        for (;;) {
          const next = entries[index + 1];
          if (next?.kind !== "subagent" && next?.kind !== "subagents") break;
          if (next.kind === "subagent") own.push(next);
          index += 1;
        }
        agentsOf(own, folds.get(entry.runId)?.agents ?? null);
        break;
      }
      // Its header says the same.
      case "subagents":
        break;
      case "tasks": {
        const fold = folds.get(entry.runId);
        const done = entry.tasks.every((task) => task.status === "completed");
        // What a finished turn planned and did belongs to its fold.
        if (done && fold && fold !== live && !fold.open) break;
        items.push({ kind: "entry", key, entry });
        break;
      }
      case "changes":
        items.push({ kind: "changes", key, entry, latest: entry === latestChanges });
        break;
      case "notice":
        if (!repeats(entry.text, asked)) items.push({ kind: "entry", key, entry });
        break;
      case "queued":
        items.push({ kind: "entry", key, entry, tight: entries[index - 1]?.kind === "queued" });
        break;
      default:
        items.push({
          kind: "entry",
          key,
          entry,
          ...(groupKey !== null && { tight: true, parent: groupKey }),
        });
    }
    if (entry.kind === "message" || entry.kind === "queued" || entry.kind === "unconfirmed") {
      const numbers = { image: 0, file: 0 };
      for (const file of entry.attachments) {
        numbers[file.type] += 1;
        items.push({
          kind: "attachment",
          key: `${key}:${file.id}`,
          entry,
          file,
          number: numbers[file.type],
          tight: true,
        });
      }
    }
  }
  return items;
}
