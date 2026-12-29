/**
 * Finds commands and settings by T3's own rules. Those load a good part of T3, so they come after the first screen;
 * until then every word simply has to be in the name.
 */
type Pick = typeof import("../ui/editor/match.ts").pick;
type Terms<T> = (item: T) => readonly [name: string, ...keywords: ReadonlyArray<string>];

let pick: Pick | null = null;

export const loadMatching = async (): Promise<void> => {
  pick = (await import("../ui/editor/match.ts")).pick;
};

export function matching<T>(
  items: ReadonlyArray<T>,
  query: string,
  terms: Terms<T>,
): ReadonlyArray<T> {
  if (pick !== null) return pick(items, query, terms).map(({ item }) => item);
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  return items.filter((item) => {
    const text = terms(item).join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
