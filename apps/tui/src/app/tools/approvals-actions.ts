import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App } from "../types.ts";
import { type ApprovalsPage, openApprovals } from "./approvals-page.ts";

const WHERE = ["approvals"];
const pageOf = (app: App): ApprovalsPage | null => {
  const page = app.page();
  return page.places().includes("approvals") ? (page as ApprovalsPage) : null;
};

export const approvalActions: ReadonlyArray<Action> = [
  {
    id: "approvals.open",
    name: "Without asking",
    terms: ["approvals", "permissions", "always allow", "allowed", "full access", "revoke"],
    on: "tools",
    when: (app) => {
      if (pageOf(app) !== null) return OPEN_ALREADY;
      return app.overview().hosts.some(({ phase }) => phase === "connected");
    },
    run: openApprovals,
  },
  {
    id: "approvals.takeBack",
    name: "Take it back",
    terms: ["revoke", "forget"],
    keys: ["x"],
    where: WHERE,
    on: "approval",
    hint: "take back",
    help: "ask again the next time",
    when: (app) => {
      const page = pageOf(app);
      return page?.approval() ? (page.locked() ?? true) : false;
    },
    run: (app) => pageOf(app)?.takeBack(),
  },
  {
    id: "approvals.host",
    name: "Of another machine",
    keys: ["o"],
    asksAtOnce: true,
    where: WHERE,
    on: "approvals",
    hint: "machine",
    help: "another machine",
    when: (app) => pageOf(app)?.canSwitch() === true,
    run: (app) => pageOf(app)?.switchHost(),
  },
];
