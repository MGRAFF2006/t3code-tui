import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App } from "../types.ts";
import { createUsagePage, type UsagePage } from "./page.ts";

const usageOf = (app: App): UsagePage | null => {
  const page = app.page();
  return page.places().includes("usage") ? (page as UsagePage) : null;
};

export const usageActions: ReadonlyArray<Action> = [
  {
    id: "usage.open",
    name: "Usage",
    terms: ["limits", "tokens", "costs", "rate limit", "subscription", "credits"],
    when: (app) => usageOf(app) === null || OPEN_ALREADY,
    run: (app) => app.push(createUsagePage(app)),
  },
  {
    id: "usage.period",
    name: "Usage of another period",
    terms: ["day", "week", "month"],
    keys: ["o"],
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
    id: "usage.refresh",
    name: "Count and read the limits again",
    terms: ["refresh", "reload"],
    on: "usage",
    where: ["usage"],
    when: (app) => usageOf(app) !== null,
    run: (app) => usageOf(app)?.refresh(),
  },
];
