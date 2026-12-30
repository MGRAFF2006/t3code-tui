import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App } from "../types.ts";
import { type AccountsPage, openAccounts } from "./page.ts";

const WHERE = ["accounts"];
const pageOf = (app: App): AccountsPage | null => {
  const page = app.page();
  return page.places().includes("accounts") ? (page as AccountsPage) : null;
};

export const accountActions: ReadonlyArray<Action> = [
  {
    id: "accounts.open",
    name: "Code and issues",
    terms: [
      ..."github gitlab bitbucket forgejo gitea azure linear jira".split(" "),
      ..."account token sign in source control forge issue tracker exception".split(" "),
    ],
    when: (app) => {
      if (pageOf(app) !== null) return OPEN_ALREADY;
      return app.overview().hosts.some(({ phase }) => phase === "connected");
    },
    run: openAccounts,
  },
  {
    id: "accounts.refresh",
    name: "Check the accounts again",
    terms: ["refresh", "reload"],
    where: WHERE,
    on: "accounts",
    when: (app) => pageOf(app) !== null,
    run: (app) => pageOf(app)?.refresh(),
  },
  {
    id: "accounts.place",
    name: "Code and issues of something else",
    terms: ["project", "machine"],
    keys: ["o"],
    asksAtOnce: true,
    where: WHERE,
    on: "accounts",
    hint: "project, machine",
    help: "another project or machine",
    when: (app) => pageOf(app) !== null,
    run: (app) => pageOf(app)?.switchPlace(),
  },
];
