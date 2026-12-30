import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App } from "../types.ts";
import { type EarlierPage, openEarlier } from "./page.ts";

const WHERE = ["earlier"];
const pageOf = (app: App): EarlierPage | null => {
  const page = app.page();
  return page.places().includes("earlier") ? (page as EarlierPage) : null;
};

export const earlierActions: ReadonlyArray<Action> = [
  {
    id: "earlier.open",
    name: "Take over earlier sessions",
    terms: ["import", "history", "claude", "codex", "pi", "conversations", "before t3"],
    on: "project",
    when: (app) => {
      if (pageOf(app) !== null) return OPEN_ALREADY;
      return app.overview().hosts.some(({ phase }) => phase === "connected");
    },
    run: openEarlier,
  },
  {
    id: "earlier.take",
    name: "Take them over",
    on: "earlier",
    where: WHERE,
    when: (app) => pageOf(app)?.folder() != null,
    run: (app) => pageOf(app)?.take(),
  },
  {
    id: "earlier.tick",
    name: "Tick",
    keys: ["v"],
    on: "earlier",
    where: WHERE,
    hint: "tick",
    help: "tick several folders",
    when: (app) => pageOf(app)?.folder() != null,
    run: (app) => pageOf(app)?.tick(),
  },
  {
    id: "earlier.again",
    name: "Look again",
    terms: ["refresh", "scan"],
    on: "earlier",
    where: WHERE,
    when: (app) => pageOf(app) !== null,
    run: (app) => pageOf(app)?.lookAgain(),
  },
  {
    id: "earlier.host",
    name: "Earlier sessions of another machine",
    keys: ["o"],
    asksAtOnce: true,
    where: WHERE,
    hint: "machine",
    help: "another machine",
    when: (app) => pageOf(app)?.canSwitch() === true,
    run: (app) => pageOf(app)?.switchHost(),
  },
];
