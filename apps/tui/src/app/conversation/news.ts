/** What came while the person was away, and where "New since you left" stands. */
import type { Entry } from "../../client/types.ts";

export interface News {
  readonly since: number;
  /** What had been on the screen, complete. null on the first visit with this page, when only times can tell. */
  readonly known: ReadonlySet<string> | null;
}

const isUnfinished = (entry: Entry) =>
  (entry.kind === "message" && entry.streaming) || ("endedAt" in entry && entry.endedAt === null);

/** Somebody leaves with these on the screen. An answer that still grew is news when they are back. */
export const leaving = (entries: ReadonlyArray<Entry>, now: number): News => ({
  since: now,
  known: new Set(entries.flatMap((entry) => (isUnfinished(entry) ? [] : [entry.key]))),
});

function isNew(entry: Entry, { since, known }: News): boolean {
  if (entry.kind === "busy" || entry.kind === "queued" || entry.kind === "unconfirmed")
    return false;
  if (entry.kind === "message" && entry.from === "you") return false;
  return known === null ? entry.at > since : !known.has(entry.key);
}

/** The first visible entry that is new: above the fold of a turn or the head of a group, never inside. */
export function firstNew(entries: ReadonlyArray<Entry>, news: News | null): string | null {
  // A thread that began after the last visit was never left.
  if (news === null || (news.known === null && (entries[0]?.at ?? 0) > news.since)) return null;
  const index = entries.findIndex((entry) => isNew(entry, news));
  // Above everything it would say nothing.
  if (index <= 0) return null;
  const { runId } = entries[index]!;
  const fold = entries.findLast(
    (entry, at) => at < index && entry.kind === "fold" && entry.runId === runId,
  );
  if (fold) return fold.key;
  let at = index;
  while (at > 0) {
    const entry = entries[at]!;
    if (!("grouped" in entry && entry.grouped)) break;
    at -= 1;
  }
  return entries[at]!.key;
}

/** The answer to put the bar on. */
export const newAnswer = (entries: ReadonlyArray<Entry>, news: News) =>
  entries.findLast(
    (entry) => entry.kind === "message" && entry.from === "agent" && isNew(entry, news),
  )?.key ?? null;
