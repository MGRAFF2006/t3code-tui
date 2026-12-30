import { browse } from "../browse.ts";
import { openLate } from "../open-late.ts";
import type { Action, App } from "../types.ts";
import type { YearPage } from "./page.ts";

const pageOf = (app: App): YearPage | null => {
  const page = app.page();
  return page.places().includes("year") ? (page as YearPage) : null;
};

export const yearActions: ReadonlyArray<Action> = [
  {
    id: "year.open",
    name: "Year summary",
    terms: ["wrapped", "review", "statistics", "yearly", "2026"],
    when: (app) => pageOf(app) === null,
    run: (app) => openLate(app, async () => (await import("./page.ts")).createYearPage(app)),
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
