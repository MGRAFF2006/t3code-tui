/** What was searched for and led somewhere, to search for it again. */
import {
  readSearchQueryHistory,
  rememberSearchQuery,
} from "@t3tools/client-runtime/search-query-history";
import type { App } from "../types.ts";

const NAME = "searches";

export function recentSearches(app: App): ReadonlyArray<string> {
  try {
    return readSearchQueryHistory(JSON.parse(app.kept.read(NAME) ?? "[]"));
  } catch {
    return [];
  }
}

export const rememberSearch = (app: App, query: string): void =>
  void app.kept.write(NAME, JSON.stringify(rememberSearchQuery(recentSearches(app), query)));

export function openSearches(app: App, search: (query: string) => void): void {
  app.open({
    kind: "pick",
    title: "Recent searches",
    placeholder: "Type to filter",
    enter: "search again",
    empty: "No search matches.",
    rows: (typed) => [
      ...recentSearches(app)
        .filter((query) => query.toLowerCase().includes(typed.trim().toLowerCase()))
        .map((query) => ({ key: `search:${query}`, title: query, run: () => search(query) })),
      ...(typed.trim() === ""
        ? [
            {
              key: "clear",
              title: "Clear recent searches",
              enter: "clear",
              run: () => {
                app.kept.write(NAME, null);
                app.say("Cleared.");
              },
            },
          ]
        : []),
    ],
  });
}
