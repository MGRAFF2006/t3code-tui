/** What came while the person was away, and where "New since you left" stands. */
import type { Entry } from "../../client/types.ts";

export type Fold = Extract<Entry, { kind: "fold" }>;

export interface News {
  readonly since: number;
  /**
   * What had been on the screen, with the length of its text. null on the first visit with this program, when only
   * times can tell.
   */
  readonly known: ReadonlyMap<string, number> | null;
  /** The message that was still growing, and how many of its rows had been on the screen. */
  readonly half?: { readonly key: string; readonly rows: number } | undefined;
}

export const startsTurn = (entry: Entry) =>
  entry.kind === "message" && entry.from !== "agent" && !entry.steered;

/** While a turn runs T3 already has a line for its fold. Nothing is folded then, so it is not drawn. */
export function liveFold(entries: ReadonlyArray<Entry>, running: boolean): Fold | null {
  if (!running) return null;
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]!;
    if (entry.kind === "fold") return entry;
    if (startsTurn(entry)) return null;
  }
  return null;
}

const lengthOf = (entry: Entry) => (entry.kind === "message" ? entry.text.length : 0);

/** The thread as it was when somebody last had its end on the screen. */
export interface SeenThread {
  readonly entries: ReadonlyArray<Entry>;
  readonly running: boolean;
}

/** Somebody leaves with this on the screen. An answer that still grew is news when they are back. */
export function leaving(
  { entries, running }: SeenThread,
  now: number,
  rowsOf: (key: string) => number,
): News {
  const live = liveFold(entries, running);
  const growing = entries.findLast((entry) => entry.kind === "message" && entry.streaming);
  return {
    since: now,
    known: new Map(
      entries.flatMap((entry) => (entry === live ? [] : [[entry.key, lengthOf(entry)] as const])),
    ),
    half: growing && { key: growing.key, rows: rowsOf(growing.key) },
  };
}

const kept = new WeakMap<object, Map<string, News>>();
/** Where somebody left each thread, for as long as the program runs. */
export function placesLeft(owner: object): Map<string, News> {
  const known = kept.get(owner) ?? new Map<string, News>();
  kept.set(owner, known);
  return known;
}

/** They only sum up what stands above them. */
const isSummary = ({ kind }: Entry) => kind === "fold" || kind === "changes" || kind === "tasks";

function isNew(entry: Entry, { since, known }: News): boolean {
  if (entry.kind === "busy" || entry.kind === "queued" || entry.kind === "unconfirmed")
    return false;
  if (entry.kind === "message" && entry.from === "you") return false;
  if (known === null) return entry.at > since;
  const length = known.get(entry.key);
  return length === undefined || lengthOf(entry) > length;
}

/** The first visible entry that is new. What a turn did meanwhile may be folded by now, then it is the fold. */
export function firstNew(
  entries: ReadonlyArray<Entry>,
  news: News | null,
  running: boolean,
): string | null {
  // A thread that began after the last visit was never left.
  if (news === null || (news.known === null && (entries[0]?.at ?? 0) > news.since)) return null;
  const live = liveFold(entries, running);
  const fresh = entries.filter((entry) => entry !== live && isNew(entry, news));
  if (fresh.every(isSummary)) return null;
  const first = fresh[0]!;
  const fold =
    news.known === null
      ? entries.find(
          (entry) => entry.kind === "fold" && entry !== live && entry.runId === first.runId,
        )
      : undefined;
  const at = Math.min(
    entries.indexOf(first),
    fold === undefined ? Infinity : entries.indexOf(fold),
  );
  // Above everything it would say nothing.
  return at <= 0 ? null : entries[at]!.key;
}

/** The answer to put the bar on. */
export const newAnswer = (entries: ReadonlyArray<Entry>, news: News) =>
  entries.findLast(
    (entry) => entry.kind === "message" && entry.from === "agent" && isNew(entry, news),
  )?.key ?? null;
