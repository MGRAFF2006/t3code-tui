/**
 * What was found, as one list. Threads and commands stand to each other as in the desktop app, with its own rule; its
 * limits are in apps/web/src/components/CommandPalette.logic.ts (filterCommandPaletteGroups). Two things are ours: a
 * command that takes something away never stands first, and settings come after what one can do.
 */
import {
  foldSearchQuery,
  isNamePhraseMatch,
  PALETTE_SECONDARY_LIMIT,
  rankSearchGroups,
  rankSearchItems,
  scoreSearchTerms,
} from "@t3tools/shared/paletteSearch";
import type { FoundTitle, SearchHit } from "../../client/areas/search/types.ts";

export interface Command<T> {
  readonly item: T;
  readonly terms: readonly [name: string, ...keywords: ReadonlyArray<string>];
  /** The name with the branch, project or thread it is about, which are left out of `terms`. */
  readonly filled?: string;
  readonly kind: "command" | "setting";
  readonly danger: boolean;
}
export type Placed<T> =
  | { readonly kind: "command"; readonly item: T }
  | { readonly kind: "thread"; readonly hit: SearchHit };

type Match = NonNullable<ReturnType<typeof scoreSearchTerms>>;

/** A command has all of these words, so nobody made a typo. */
export const fits = <T>(commands: ReadonlyArray<Command<T>>, query: string): boolean => {
  const folded = foldSearchQuery(query);
  return commands.some(({ terms }) => scoreSearchTerms(folded, terms)?.strong === true);
};

export function placed<T>(
  commands: ReadonlyArray<Command<T>>,
  query: string,
  hits: ReadonlyArray<SearchHit>,
  title: FoundTitle | null,
): ReadonlyArray<Placed<T>> {
  const folded = foldSearchQuery(query);
  // Forgiven for commands under the same condition as for threads: nothing fits without it.
  const ranked = rankSearchItems(commands, ({ terms }, { typos }) =>
    scoreSearchTerms(folded, terms, { typos: typos && title?.strong !== true }),
  );
  const doing = ranked.filter(({ item }) => item.kind === "command");
  // The first row is what Enter takes.
  const safe = doing.findIndex(({ item }) => !item.danger);
  if (safe > 0) doing.unshift(...doing.splice(safe, 1));
  // Found only by what it is about: whoever types that means the thread.
  const own = new Set(ranked.map(({ item }) => item));
  const about = rankSearchItems(
    commands.filter((each) => each.filled !== undefined && !own.has(each)),
    ({ filled, terms }) => scoreSearchTerms(folded, [filled!, ...terms.slice(1)]),
  ).toSorted((a, b) => Number(a.item.danger) - Number(b.item.danger));
  const settings = ranked.filter(({ item }) => item.kind === "setting");
  const at = (...places: ReadonlyArray<SearchHit["place"]>) =>
    hits
      .filter(({ place }) => places.includes(place))
      .map((hit): Placed<T> => ({ kind: "thread", hit }));

  const phrases = at("phrase");
  const isNamed = ({ match }: { readonly match: Match }) =>
    phrases.length > 0 && isNamePhraseMatch(match.quality);
  const named = doing.filter(isNamed);
  const others = doing.filter((each) => !isNamed(each));
  const most = title === null ? others.length : PALETTE_SECONDARY_LIMIT;
  const groups = rankSearchGroups<string, Pick<Match, "score" | "quality" | "strong">, Match>(
    [
      { group: "commands", items: doing.map(({ match }) => match) },
      { group: "threads", items: title === null ? [] : [title] },
    ],
    // They are scored already. A match that is not strong would only be asked for a second time.
    (match) => match as Match,
  ).map(({ group }) => group);
  const inOrder = (thread: ReadonlyArray<Placed<T>>, command: typeof doing) =>
    (groups.length === 0 ? ["threads"] : groups).flatMap((group) =>
      group === "threads" ? thread : command.map(asCommand),
    );
  const asCommand = ({ item }: (typeof doing)[number]): Placed<T> => ({
    kind: "command",
    item: item.item,
  });
  return [
    ...inOrder(at("name"), named),
    ...phrases,
    ...inOrder(at("title"), others.slice(0, most)),
    ...about.map(asCommand),
    ...at("message"),
    ...others.slice(most).map(asCommand),
    ...settings.map(asCommand),
    ...at("rest"),
  ];
}
