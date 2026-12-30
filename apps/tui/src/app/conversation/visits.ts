/** When somebody left this thread and came back, and what they are shown then. */
import type { OpenThread, T3Client, ThreadRef } from "../../client/types.ts";
import { firstNew, leaving, type News, newAnswer, placesLeft, type SeenThread } from "./news.ts";
import type { Reader } from "./reader.ts";

const CATCH_UP_MS = 2_000;
const AWAY_MS = 60_000;
const JUST_NOW_MS = 60_000;

export interface Visits {
  /** What came while the person was away. It stays in sight until the next visit. */
  readonly news: () => News | null;
  /** All of this is on the screen now. */
  readonly drawn: (thread: SeenThread) => void;
  readonly leave: () => void;
  /** Opened again: like the first time, but it is known what was seen. False when nobody was away. */
  readonly back: () => boolean;
  /** On the screen again, maybe after a glance aside, which counts as no visit. True when they were really away. */
  readonly shown: () => boolean;
  /** After every change of the thread. */
  readonly look: (thread: OpenThread) => void;
  /** Somebody pressed a key. From now on nothing moves under their hands. */
  readonly isHere: () => void;
}

export function createVisits(host: {
  readonly client: T3Client;
  readonly ref: ThreadRef;
  readonly now: () => number;
  readonly reader: Reader;
  /** Where nothing is new: at the last message of the person, not at the end. */
  readonly startsAtMine: () => boolean;
}): Visits {
  const { client, ref, now, reader, startsAtMine } = host;
  const opened = now();
  const places = placesLeft(client);
  const key = `${ref.environmentId}:${ref.threadId}`;
  let news: News | null = null;
  /** News since then, until the server's own state was looked at. Not yet known: undefined. */
  let looksFor: News | null | undefined;
  let liveSince: number | null = null;
  /** The thread as the person last saw all of it. */
  let seen: SeenThread | null = null;
  let left: News | null = null;
  /** Their last message, while the thread is only being opened. */
  let mine: string | null | undefined;

  const show = ({ entries, running }: OpenThread, since: News) => {
    const first = firstNew(entries, since, running);
    if (first === null) return;
    news = since;
    const half = since.half?.key === first ? since.half.rows : 0;
    reader.showNew(newAnswer(entries, since) ?? first, half);
  };
  const firstVisit = ({ seenAt, entries }: OpenThread): News | null => {
    const here = places.get(key);
    // Unless it was looked at on another machine since.
    if (here !== undefined && (seenAt ?? 0) < here.since + JUST_NOW_MS) return here;
    // A thread that began just now was started here, and nobody has left it.
    if (seenAt === null || entries[0]!.at > opened - JUST_NOW_MS) return null;
    return { since: seenAt, known: null };
  };
  const back = () => {
    if (left === null) return false;
    looksFor = left;
    liveSince = null;
    left = null;
    return true;
  };

  return {
    news: () => news,
    drawn: (thread) => {
      seen = thread;
    },
    leave: () => {
      if (seen !== null) left ??= leaving(seen, now(), reader.rowsOf);
      if (left !== null) places.set(key, left);
    },
    back,
    shown: () => {
      const wasAway = left !== null && now() - left.since >= AWAY_MS && back();
      left = null;
      return wasAway;
    },
    look: (thread) => {
      if (looksFor === undefined) {
        looksFor = firstVisit(thread);
        mine = startsAtMine() ? null : undefined;
      }
      // The saved state can miss it, so it is looked for until the live one is there or a key was pressed.
      if (mine !== undefined && firstNew(thread.entries, looksFor, thread.running) === null) {
        const last = thread.entries.findLast(
          (entry) => entry.kind === "message" && entry.from === "you",
        );
        if (last && last.key !== mine) reader.show(last.key);
        mine = thread.freshness === "live" ? undefined : (last?.key ?? null);
      }
      if (looksFor === null) return;
      if (news !== looksFor) show(thread, looksFor);
      // The first live state can still be the saved one, and what is missing follows in a moment.
      if (thread.freshness === "live" && thread.upTo > 0) liveSince ??= now();
      if (liveSince !== null && now() - liveSince >= CATCH_UP_MS) looksFor = null;
    },
    isHere: () => {
      mine = undefined;
      if (liveSince !== null) looksFor = null;
    },
  };
}
