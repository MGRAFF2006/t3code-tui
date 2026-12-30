/** Puts the entries of a thread in the order and the groups of the design. Pure: what is open comes from outside. */
import type { Attachment, Entry } from "../../client/types.ts";
import { isSameCall } from "./refused.ts";
import { firstNew, liveFold, type News, startsTurn } from "./news.ts";

export type EntryOf<K extends Entry["kind"]> = Extract<Entry, { kind: K }>;
export type Tool = EntryOf<"tool">;
export type Holder = EntryOf<"message" | "queued" | "unconfirmed" | "tool">;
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
        /** On the line of a folded turn: nobody stopped it, T3 was started again. */
        readonly byRestart?: boolean;
        /** The person declined this call. */
        readonly refused?: boolean;
        /** When the turn behind a fold came to its end. The fold itself only knows when it began. */
        readonly endedAt?: number;
      }
    | {
        readonly kind: "group";
        readonly entry: EntryOf<"work">;
        /** The calls below it, once it is open. */
        readonly calls: ReadonlyArray<Entry>;
        /** Those of them that a setting leaves out. */
        readonly hidden?: number;
        /** Those that the person declined, once T3 says so. */
        readonly declined?: number;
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
    /** The agent began anew with the message below and knows nothing of what stands above. */
    | { readonly kind: "fresh" }
    /** The end of a turn that did not come to its own end. */
    | {
        readonly kind: "stopped";
        readonly from: number | null;
        readonly to: number;
        readonly byRestart?: boolean;
      }
    /** T3 has no words for what went wrong, but the turn did fail. */
    | { readonly kind: "failed"; readonly at: number }
    | { readonly kind: "earlier" }
  );

/** Which calls are shown. What runs or waits for the person always is. */
export type CallsShown = "all" | "failed" | "none";

export interface ArrangeOptions {
  /** Asked for each turn, because one can be opened with everything in it. */
  readonly calls?: (runId: Entry["runId"]) => CallsShown;
  readonly running: boolean;
  /** Later entries are new, or null when nothing is. */
  readonly news: News | null;
  readonly loadingEarlier: boolean;
  /** Messages with which the agent began anew. */
  readonly freshStarts?: ReadonlyArray<string>;
  readonly agentsOpen: (key: string, active: number) => boolean;
  /** What a request that waits already says above the box. */
  readonly asked: ReadonlyArray<string>;
  /** The last turn failed. */
  readonly failed: boolean;
  /** The turn that was stopped from here, before T3 says so itself. */
  readonly stopped: {
    readonly runId: Entry["runId"];
    readonly from: number | null;
    readonly to: number;
  } | null;
}

export const waits = (entry: Entry) => entry.kind === "queued" || entry.kind === "unconfirmed";
const isGrouped = (entry: Entry | undefined) =>
  entry !== undefined && "grouped" in entry && entry.grouped;

/** T3 writes what became of an approval between the calls of a group, without saying that it belongs there. */
function isInside(entries: ReadonlyArray<Entry>, at: number): boolean {
  let next = at;
  while (entries[next]?.kind === "notice") next += 1;
  return isGrouped(entries[next]);
}

/** The calls that follow the open group at this place. */
export function callsOf(entries: ReadonlyArray<Entry>, group: number): Array<Entry> {
  const calls: Array<Entry> = [];
  for (let at = group + 1; at < entries.length && isInside(entries, at); at += 1)
    calls.push(entries[at]!);
  return calls;
}

/** The newest moment of every turn. */
function endsOf(entries: ReadonlyArray<Entry>): ReadonlyMap<Entry["runId"], number> {
  const ends = new Map<Entry["runId"], number>();
  for (const { runId, at } of entries)
    if (runId !== null) ends.set(runId, Math.max(at, ends.get(runId) ?? 0));
  return ends;
}

const repeats = (text: string, asked: ReadonlyArray<string>) =>
  asked.some((each) => isSameCall(each, text));

/** The agent's own names for asking and planning. What they do has its own place in the conversation. */
const UNSAID: ReadonlySet<string> = new Set([
  "AskUserQuestion",
  "request_user_input",
  "ExitPlanMode",
]);

/** T3 ends a turn that waits for an answer when its server starts again, and says so in a notice. */
const RESTARTED = /^Cancelled because the server (?:restarted|shut down)/u;
export const isRestart = (entry: Entry | undefined) =>
  entry?.kind === "notice" && RESTARTED.test(entry.text);
/** T3's notices about an answered approval: `Declined: rm -rf build`. */
const DECIDED = /^(?:Approved[^:]*|Declined|Not answered): /u;
const callFor = (entries: ReadonlyArray<Entry>, notice: EntryOf<"notice">) =>
  entries.findLast(
    (entry) =>
      entry.kind === "tool" &&
      entry.runId === notice.runId &&
      isSameCall(entry.label, notice.text.replace(DECIDED, "")),
  ) ?? null;

/** A picture an agent looked at, as a file that can be opened like those of messages. */
const TOOL = "tool:";
const imageOf = (key: string, path: string): Attachment => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const kind = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return {
    id: `${TOOL}${key}`,
    type: "image",
    name,
    mimeType: `image/${kind === "jpg" ? "jpeg" : kind}`,
    sizeBytes: 0,
  };
};
/** The call a picture belongs to, or null for a file of a message. */
export const toolOf = ({ id }: Attachment) => (id.startsWith(TOOL) ? id.slice(TOOL.length) : null);

const isHidden = (entry: Entry, shown: CallsShown) =>
  shown !== "all" &&
  entry.kind === "tool" &&
  entry.endedAt !== null &&
  (shown === "none" || entry.state === "done");

export function arrange(
  entries: ReadonlyArray<Entry>,
  options: ArrangeOptions,
): ReadonlyArray<Item> {
  const { running, asked, news, agentsOpen, calls: callsShown = () => "all" } = options;
  const live = liveFold(entries, running);
  const marker = firstNew(entries, news, running);
  const latestChanges = entries.findLast((entry) => entry.kind === "changes");
  const folds = new Map(
    entries.flatMap((entry) => (entry.kind === "fold" ? [[entry.runId, entry] as const] : [])),
  );
  const ends = endsOf(entries);
  const restarted = new Set(entries.flatMap((entry) => (isRestart(entry) ? [entry.runId] : [])));
  const refusals = new Set(
    entries.flatMap((entry) =>
      entry.kind === "notice" && entry.text.startsWith("Declined: ")
        ? (callFor(entries, entry)?.key ?? [])
        : [],
    ),
  );
  // The same question may have been asked and answered in an earlier turn.
  const turnAt = entries.findLastIndex(startsTurn);
  const isAsked = (text: string, index: number) => index > turnAt && repeats(text, asked);
  const items: Array<Item> = [];
  if (options.loadingEarlier) items.push({ kind: "earlier", key: "earlier" });
  let groupKey: string | null = null;
  const grouped = new Set<Entry["runId"]>();

  const agentsOf = (own: ReadonlyArray<Subagent>, counts: EntryOf<"fold">["agents"]) => {
    const key = `agents:${own[0]?.key ?? live?.key}`;
    const active = Math.max(
      own.filter(({ state }) => state === "running").length,
      counts?.active ?? 0,
    );
    // With a closed fold T3 only leaves those in sight that need a look.
    const needsLook = own.some(({ state }) => state === "failed");
    const open = own.length > 0 && agentsOpen(key, active + Number(needsLook));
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
    if (key === marker) items.push({ kind: "new", key: "new", since: news!.since });
    if (entry.kind === "message" && options.freshStarts?.includes(entry.id))
      items.push({ kind: "fresh", key: `fresh:${key}` });
    if (groupKey !== null && !isInside(entries, index)) groupKey = null;
    switch (entry.kind) {
      case "fold":
        if (entry !== live)
          items.push({
            kind: "entry",
            key,
            entry,
            endedAt: Math.max(entry.at, ends.get(entry.runId) ?? 0),
            byRestart: restarted.has(entry.runId),
          });
        else if (entry.agents && entry.agents.total > 0) {
          const own = entries.filter(
            (each): each is Subagent => each.kind === "subagent" && each.runId === entry.runId,
          );
          if (own.length === 0) agentsOf([], entry.agents);
        }
        break;
      case "work": {
        // The call that waits for the answer already stands in the request.
        const calls = callsOf(entries, index);
        const isWaiting = (call: Entry) =>
          (call.kind === "tool" && call.endedAt === null && isAsked(call.label, index)) ||
          (call.kind === "notice" && call.text.startsWith("Approval requested"));
        if (
          entry.state === "running" &&
          (entry.open ? calls.length > 0 && calls.every(isWaiting) : isAsked(entry.label, index))
        ) {
          index += calls.length;
          break;
        }
        const shown = callsShown(entry.runId);
        const isOver = entry.state !== "running";
        if (isOver && (shown === "none" || (shown === "failed" && entry.state === "done"))) {
          index += calls.length;
          break;
        }
        groupKey = key;
        const hidden = calls.filter((call) => isHidden(call, shown)).length;
        const declined = calls.filter((call) => refusals.has(call.key)).length;
        items.push({
          kind: "group",
          key,
          entry,
          calls,
          ...(hidden > 0 && { hidden }),
          ...(declined > 0 && { declined }),
        });
        break;
      }
      case "subagent": {
        // One turn has one group, wherever it started them.
        if (grouped.has(entry.runId)) break;
        grouped.add(entry.runId);
        const own = entries.filter(
          (each): each is Subagent => each.kind === "subagent" && each.runId === entry.runId,
        );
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
        // T3's words for the request itself. What came of it stands in the calls after it.
        if (
          entry.text.startsWith("Approval requested") ||
          isAsked(entry.text, index) ||
          // That it was allowed is plain once it runs.
          entry.text.startsWith("Approved") ||
          (DECIDED.test(entry.text) && callFor(entries, entry) !== null)
        )
          break;
        if (entry.text === "Interrupted" || isRestart(entry)) {
          const byRestart = isRestart(entry);
          const fold = folds.get(entry.runId);
          // The line of the folded turn says it.
          if (byRestart && fold && fold !== live) break;
          const start = entries.findLast((each, at) => at < index && startsTurn(each));
          items.push({ kind: "stopped", key, from: start?.at ?? null, to: entry.at, byRestart });
          break;
        }
        items.push({ kind: "entry", key, entry });
        break;
      case "queued":
        items.push({ kind: "entry", key, entry, tight: entries[index - 1]?.kind === "queued" });
        break;
      default:
        if (entry.kind === "tool" && UNSAID.has(entry.label)) break;
        if (isHidden(entry, callsShown(entry.runId))) break;
        if (entry.kind === "tool" && entry.endedAt === null && isAsked(entry.label, index)) break;
        items.push({
          kind: "entry",
          key,
          entry,
          ...(refusals.has(key) && { refused: true }),
          ...(groupKey !== null && { tight: true, parent: groupKey }),
        });
    }
    if (entry.kind === "tool" && entry.image !== undefined && items.at(-1)?.key === key)
      items.push({
        kind: "attachment",
        key: `${key}:image`,
        entry,
        file: imageOf(entry.key, entry.image),
        number: 0,
        tight: true,
        ...(groupKey !== null && { parent: groupKey }),
      });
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
  // Everything after it was left out.
  if (items.at(-1)?.kind === "new") items.pop();
  if (options.failed) {
    const last = entries.findLast((entry) => !waits(entry));
    const ofTurn = entries.slice(entries.findLastIndex(startsTurn));
    if (last && !ofTurn.some(({ kind }) => kind === "error")) {
      const at = items.findLastIndex((item) => !("entry" in item) || !waits(item.entry));
      items.splice(at + 1, 0, {
        kind: "failed",
        key: "failed",
        at: ends.get(last.runId) ?? last.at,
      });
    }
  }
  const { stopped } = options;
  if (stopped !== null && !items.some(({ kind }) => kind === "stopped")) {
    const last = items.findLastIndex(
      (item) => "entry" in item && item.entry.runId === stopped.runId && !waits(item.entry),
    );
    const next = items[last + 1];
    // Once T3 has folded the turn, its fold says it.
    const isFolded = entries.some((each) => each.kind === "fold" && each.runId === stopped.runId);
    if (last >= 0 && !isFolded && (next?.kind !== "entry" || waits(next.entry)))
      items.splice(last + 1, 0, {
        kind: "stopped",
        key: "stopped",
        from: stopped.from,
        to: stopped.to,
      });
  }
  return items;
}
