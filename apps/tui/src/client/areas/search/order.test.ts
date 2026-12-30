import { expect, it } from "@effect/vitest";
import { orderThreads, readings } from "./order.ts";

const find = (query: string, titles: ReadonlyArray<string>) =>
  orderThreads({
    threads: titles,
    keyOf: (title) => title,
    keyOfMatch: ({ threadId }) => threadId,
    subjectOf: (title) => ({ title }) as never,
    query,
    fits: true,
    open: null,
    now: 0,
    messages: { query: "", matches: [], locked: false },
    shown: null,
  }).hits.map(({ thread }) => thread);

it("finds a title with umlauts by a query without them, and each word either way", () => {
  const titles = ["Größe der Messe prüfen", "Neue Matten"];
  for (const query of ["groesse", "grosse", "messe groesse", "groesse pruefen messe", "Größe"])
    expect(find(query, titles)).toEqual([titles[0]]);
  expect(find("neue", titles)).toEqual([titles[1]]);
  expect(readings("aeae ueue ssss oeoe")).toHaveLength(8);
});
