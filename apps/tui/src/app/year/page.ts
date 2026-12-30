/** The year with T3 Code, as text. The moving version with a card to share is a page for the browser. */
import type { YearState } from "../../client/areas/year/types.ts";
import { quiet } from "../../ui/blocks/text.ts";
import { browse } from "../browse.ts";
import { createReader } from "../reader.ts";
import type { Action, App, HintEntry, Page } from "../types.ts";
import { type Piece, yearPieces } from "./parts.ts";

function createYearPage(app: App): Page & { readonly address: () => string | null } {
  const year = app.client.year();
  const stop = year.subscribe(() => app.redraw("data"));
  const rowOf = (id: string) => app.overview().threads.find(({ ref }) => ref.threadId === id);
  let drawn: { readonly of: YearState; readonly pieces: ReadonlyArray<Piece> } | null = null;
  const pieces = () => {
    const of = year.get();
    if (drawn?.of !== of) drawn = { of, pieces: yearPieces(of, (id) => rowOf(id)?.title ?? null) };
    return drawn.pieces;
  };
  const enter = () => {
    const about = reader.about();
    const row = about?.kind === "thread" ? rowOf(about.id) : undefined;
    if (row) app.openThread(row.ref, { over: true });
  };
  const reader = createReader(app, { pieces, enter, copied: "Text" });
  return {
    key: "year",
    title: () => ({ text: "Year summary", where: String(year.get().report?.year ?? "") }),
    places: () => ["year", "read"],
    marked: () => ["year"],
    hints: (): ReadonlyArray<HintEntry> => [
      "page.step",
      ...(reader.about()?.kind === "thread"
        ? [{ id: "page.enter", label: "open the thread" }]
        : []),
      "page.copy",
      "year.browser",
      "app.menu",
      "page.back",
    ],
    status: () => ({
      left: [],
      right: [quiet(year.get().loading ? "adding up" : "")],
    }),
    body: reader.body,
    moves: reader.moves,
    address: () => {
      const host = app.overview().hosts.find(({ phase }) => phase === "connected");
      return host ? app.client.webPage(host.environmentId, "/wrapped") : null;
    },
    close: () => {
      stop();
      year.close();
    },
  };
}
type Open = ReturnType<typeof createYearPage>;
const pageOf = (app: App): Open | null => {
  const page = app.page();
  return page.places().includes("year") ? (page as Open) : null;
};

export const yearActions: ReadonlyArray<Action> = [
  {
    id: "year.open",
    name: "Year summary",
    terms: ["wrapped", "review", "statistics", "yearly", "2026"],
    when: (app) => pageOf(app) === null,
    run: (app) => app.push(createYearPage(app)),
  },
  {
    id: "year.browser",
    name: "Open it in the browser, with a card to share",
    terms: ["share", "picture", "card", "wrapped"],
    keys: ["b"],
    where: ["year"],
    on: "year",
    hint: "browser, to share",
    help: "the page with a card to share",
    when: (app) =>
      pageOf(app) !== null &&
      (pageOf(app)?.address() != null || "The address of a machine is not known yet."),
    run: (app) => {
      const address = pageOf(app)?.address();
      if (address) browse(app, address);
    },
  },
];
