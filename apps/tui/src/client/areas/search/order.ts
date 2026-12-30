/**
 * The threads of Ctrl+K in the order of the desktop app. Its rule for one list is in client-runtime; how titles and
 * messages stand to each other is only in apps/web/src/components/CommandPalette.logic.ts (filterCommandPaletteGroups)
 * and CommandPaletteThreadItems.tsx, and copied here. Pure.
 */
import {
  type EnvironmentThreadSearchMatch,
  insertLead,
  leadFor,
  nextShownOrder,
  type ShownOrder,
} from "@t3tools/client-runtime/state/thread-search";
import {
  foldSearchQuery,
  isMessagePhraseMatch,
  isMessageWordMatch,
  isNamePhraseMatch,
  PALETTE_MESSAGE_LIMIT,
  PALETTE_THREAD_LIMIT,
  rankMessageMatches,
  rankSearchItems,
  scoreThreadSearch,
  type ThreadSearchSubject,
} from "@t3tools/shared/paletteSearch";
import type { FoundTitle, SearchPlace } from "./types.ts";

const SPELLINGS: Readonly<Record<string, string>> = { ae: "a", oe: "o", ue: "u", ss: "ß" };
/** More words than this are not tried in every mix. */
const MIXED_WORDS = 3;

/**
 * What a query can also mean to somebody whose keyboard has no umlauts: "groesse" finds "Größe". T3 folds "ö" to "o" and
 * knows nothing of "oe". Each word can be meant either way, "messe" is not "meße". The query itself comes first.
 */
export function readings(folded: string): ReadonlyArray<string> {
  let found = [""];
  let mixed = 0;
  for (const word of folded.split(" ")) {
    const other = word.replaceAll(/[aou]e|ss/gu, (letters) => SPELLINGS[letters]!);
    const ways = other === word || mixed === MIXED_WORDS ? [word] : [word, other];
    if (ways.length > 1) mixed += 1;
    found = found.flatMap((before) =>
      ways.map((way) => (before === "" ? way : `${before} ${way}`)),
    );
  }
  return found;
}

export interface Ordered<T> {
  readonly hits: ReadonlyArray<{
    readonly thread: T;
    readonly place: SearchPlace;
    /** Set when it is there for a message. */
    readonly match: EnvironmentThreadSearchMatch | null;
  }>;
  readonly title: FoundTitle | null;
  /** To hand in again, so that rows on the screen keep their places when a slower machine answers. */
  readonly shown: ShownOrder;
}

export function orderThreads<T>(input: {
  readonly threads: ReadonlyArray<T>;
  readonly keyOf: (thread: T) => string;
  readonly keyOfMatch: (match: EnvironmentThreadSearchMatch) => string;
  readonly subjectOf: (thread: T) => ThreadSearchSubject;
  readonly query: string;
  readonly fits: boolean;
  /** The thread that is open. Going to it does nothing, so it stands last. */
  readonly open: string | null;
  readonly now: number;
  readonly messages: {
    readonly query: string;
    readonly matches: ReadonlyArray<EnvironmentThreadSearchMatch>;
    readonly locked: boolean;
  };
  readonly shown: ShownOrder | null;
}): Ordered<T> {
  const { threads, keyOf, keyOfMatch, subjectOf, query, fits, open, now, messages } = input;
  const folded = foldSearchQuery(query);
  const byKey = new Map(threads.map((thread) => [keyOf(thread), thread]));
  const subjectOfMatch = (match: EnvironmentThreadSearchMatch) => {
    const thread = byKey.get(keyOfMatch(match));
    return thread && subjectOf(thread);
  };
  const ranked = new Map(
    rankMessageMatches(messages.matches, subjectOfMatch, folded, now, {
      withoutTitleMatches: true,
    }).map((match) => [keyOfMatch(match), match]),
  );
  const shown = nextShownOrder(
    input.shown,
    messages.query,
    [...ranked.keys()],
    PALETTE_MESSAGE_LIMIT,
    {
      locked: messages.locked,
      canLead: (key) => key !== open && isMessageWordMatch(ranked.get(key)?.quality),
    },
  );
  const inMessages = shown.keys.slice(0, shown.shown).filter((key) => ranked.has(key));
  const phrases = new Set(
    inMessages.filter(
      (key) => messages.query === query.trim() && isMessagePhraseMatch(ranked.get(key)?.quality),
    ),
  );

  const meant = readings(folded);
  const titles = rankSearchItems(threads, (thread, { typos }) => {
    const subject = subjectOf(thread);
    for (const reading of meant) {
      const match = scoreThreadSearch(reading, subject, now, { typos: typos && !fits });
      if (match !== null) return match;
    }
    return null;
  });
  // The open thread does not decide where the threads stand among the commands.
  const best = titles.find(({ item }) => keyOf(item) !== open)?.match;
  const named: Array<string> = [];
  const titled: Array<string> = [];
  const rest: Array<string> = [];
  const contextOnly = new Set<string>();
  for (const { item, match } of titles.toSorted(
    (a, b) => Number(keyOf(a.item) === open) - Number(keyOf(b.item) === open),
  )) {
    const key = keyOf(item);
    if (named.length + titled.length >= PALETTE_THREAD_LIMIT) {
      rest.push(key);
      continue;
    }
    const isName = key !== open && phrases.size > 0 && isNamePhraseMatch(match.quality);
    if (!isName && phrases.has(key)) continue;
    (isName ? named : titled).push(key);
    if (match.contextOnly) contextOnly.add(key);
  }
  const listed = new Set([...named, ...titled]);
  const said = [...phrases].filter((key) => !listed.has(key));
  const others = inMessages.filter((key) => !listed.has(key) && !phrases.has(key));
  const leading = contextOnly.size === 0 ? null : leadFor(shown, query);
  const lead = others.find((key) => key === leading);
  const withLead =
    lead === undefined ? titled : insertLead(titled, lead, (key) => contextOnly.has(key));
  const taken = new Set([...listed, ...said, ...others]);
  const hitsOf = (keys: ReadonlyArray<string>, place: SearchPlace) =>
    keys.map((key) => ({
      thread: byKey.get(key)!,
      place,
      match: listed.has(key) ? null : (ranked.get(key) ?? null),
    }));
  return {
    hits: [
      ...hitsOf(named, "name"),
      ...hitsOf(said, "phrase"),
      ...hitsOf(withLead, "title"),
      ...hitsOf(
        others.filter((key) => key !== lead),
        "message",
      ),
      // The desktop app stops before these. They are found here all the same, behind everything else.
      ...hitsOf(
        [...rest, ...shown.keys.slice(shown.shown)].filter(
          (key) => !taken.has(key) && byKey.has(key),
        ),
        "rest",
      ),
    ],
    title: best
      ? {
          score: best.score,
          quality: best.quality,
          groupQuality: best.groupQuality,
          strong: best.strong,
        }
      : null,
    shown,
  };
}
