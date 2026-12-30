import { OPEN_ALREADY } from "../open-already.ts";
import { openLate } from "../open-late.ts";
import type { Action, App } from "../types.ts";
import type { UsagePage } from "./page.ts";

const usageOf = (app: App): UsagePage | null => {
  const page = app.page();
  return page.places().includes("usage") ? (page as UsagePage) : null;
};

const open = (app: App, start?: "prices") =>
  openLate(app, async () => (await import("./page.ts")).createUsagePage(app, start));

export const usageActions: ReadonlyArray<Action> = [
  {
    id: "usage.open",
    name: "Usage",
    terms: ["limits", "tokens", "costs", "rate limit", "subscription", "credits"],
    when: (app) => usageOf(app) === null || OPEN_ALREADY,
    run: (app) => open(app),
  },
  {
    id: "usage.toPrices",
    name: "Prices of models",
    terms: ["price", "cost", "price list"],
    run: (app) => {
      const page = usageOf(app);
      if (page) page.goToPrices();
      else open(app, "prices");
    },
  },
  {
    id: "usage.period",
    name: "Usage of another period",
    terms: ["day", "week", "month"],
    keys: ["o"],
    asksAtOnce: true,
    where: ["usage"],
    on: "usage",
    hint: "period",
    help: "a day, a week, a month, three months",
    when: (app) => usageOf(app) !== null,
    run: (app) => usageOf(app)?.pickPeriod(),
  },
  {
    id: "usage.answer",
    name: "Decide whether it is counted",
    on: "usage-question",
    where: ["usage"],
    when: (app) => usageOf(app)?.about()?.kind === "question",
    run: (app) => usageOf(app)?.open(),
  },
  {
    id: "usage.reset",
    name: "Use a saved reset",
    terms: ["credit"],
    on: "usage-account",
    where: ["usage"],
    when: (app) => {
      const about = usageOf(app)?.about();
      if (about?.kind !== "account") return false;
      return about.account.resets.length > 0 || "This account has no saved reset.";
    },
    run: (app) => usageOf(app)?.open(),
  },
  {
    id: "usage.price",
    name: "Set what it costs",
    terms: ["price", "cost", "alias"],
    on: "usage-model",
    where: ["usage"],
    when: (app) => usageOf(app)?.about()?.kind === "model",
    run: (app) => usageOf(app)?.open(),
  },
  {
    id: "usage.price.clear",
    name: "Back to the usual price",
    keys: ["x"],
    on: "usage-model",
    where: ["usage"],
    hint: "usual price",
    help: "back to the usual price",
    when: (app) => {
      const page = usageOf(app);
      if (page?.about()?.kind !== "model") return false;
      return page.hasOwnPrice() || "It has the usual price.";
    },
    run: (app) => usageOf(app)?.clearPrice(),
  },
  {
    id: "usage.prices",
    name: "Fetch newer prices",
    terms: ["price list", "costs", "models"],
    on: "usage",
    where: ["usage"],
    when: (app) => usageOf(app) !== null,
    run: (app) => usageOf(app)?.fetchPrices(),
  },
  {
    id: "usage.refresh",
    name: "Count and read the limits again",
    terms: ["refresh", "reload"],
    on: "usage",
    where: ["usage"],
    when: (app) => usageOf(app) !== null,
    run: (app) => usageOf(app)?.refresh(),
  },
];
