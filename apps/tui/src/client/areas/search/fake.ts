import type { FakeEntry } from "../../fake-data.ts";
import type { Simulation } from "../../fake-simulate.ts";
import { createSignal } from "../../signal.ts";
import type { FoundTitle, SearchArea, SearchHit, SearchState } from "./types.ts";

/** Plain substring search; the order of the real one comes from T3's ranking. */
export const fakeSearch = (
  simulation: Simulation,
  entries: () => ReadonlyArray<FakeEntry>,
): SearchArea => ({
  search: () => {
    const state = createSignal<SearchState>({
      query: "",
      hits: [],
      title: null,
      pending: false,
      problem: null,
    });
    /** All of them fit equally well here: a word that is in the title. */
    const titleOf = (hits: ReadonlyArray<SearchHit>): FoundTitle | null =>
      hits.length === 0 ? null : { score: 0.9, quality: 0.9, groupQuality: 0.9, strong: true };
    let closed = false;
    const byTitle = (query: string): ReadonlyArray<SearchHit> =>
      entries()
        .filter(({ row }) =>
          `${row.title} ${row.projectTitle} ${row.branch ?? ""}`.toLowerCase().includes(query),
        )
        .map(({ row }) => ({ row, place: "title" as const, snippet: null, messageId: null }));
    const byMessage = (query: string, known: ReadonlyArray<SearchHit>) =>
      entries().flatMap(({ row, thread }): ReadonlyArray<SearchHit> => {
        if (known.some((hit) => hit.row.key === row.key)) return [];
        const found = thread.projection.turnItems.findLast(
          (item) =>
            (item.type === "user_message" || item.type === "assistant_message") &&
            item.text.toLowerCase().includes(query),
        );
        if (found?.type !== "user_message" && found?.type !== "assistant_message") return [];
        const at = found.text.toLowerCase().indexOf(query);
        return [
          {
            row,
            place: "message",
            snippet: found.text.slice(Math.max(0, at - 30), at + 90).replaceAll("\n", " "),
            messageId: found.messageId,
          },
        ];
      });
    return {
      get: state.get,
      subscribe: state.subscribe,
      set: (query) => {
        const wanted = query.trim().toLowerCase();
        const titles = byTitle(wanted);
        const deep = wanted.length >= 3;
        state.set({ query, hits: titles, title: titleOf(titles), pending: deep, problem: null });
        if (!deep) return;
        void simulation
          .act("search", null, () => byMessage(wanted, titles))
          .then((found) => {
            if (closed || state.get().query !== query) return;
            state.set(
              "ok" in found
                ? { ...state.get(), pending: false, problem: found.message }
                : { ...state.get(), hits: [...titles, ...found], pending: false },
            );
          });
      },
      picked: () => {},
      close: () => {
        closed = true;
      },
    };
  },
});
