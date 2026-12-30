/** The year with T3 Code, as text. The moving version with a card to share is a page for the browser. */
import type { YearState } from "../../client/areas/year/types.ts";
import { quiet } from "../../ui/blocks/text.ts";
import { createReader } from "../reader.ts";
import type { App, HintEntry, Page } from "../types.ts";
import { type Piece, yearPieces } from "./parts.ts";

export interface YearPage extends Page {
  readonly address: () => string | null;
}

export function createYearPage(app: App): YearPage {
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
