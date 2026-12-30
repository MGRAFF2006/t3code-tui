/** Everything about pull requests and issues for the table: the two lists, their pages, and the links of a thread. */
import type { Action } from "../types.ts";
import { discussionActions } from "./discussion-actions.ts";
import { guideActions } from "./guide-actions.ts";
import { issueActions } from "./issue-actions.ts";
import { linkActions } from "./links.ts";
import { issueList, openIssueList, openPullList, pullList } from "./lists.ts";
import { pullActions } from "./pull-actions.ts";

export const forgeActions: ReadonlyArray<Action> = [
  {
    id: "app.pulls",
    name: "Pull requests",
    terms: ["pr", "review", "merge", "github", "gitlab"],
    when: (app) =>
      app.overview().hosts.length > 0 || "Connect to a machine first. ^K “Connect” does it.",
    run: openPullList,
  },
  {
    id: "app.issues",
    name: "Issues",
    terms: ["tickets", "bugs", "linear", "jira", "github"],
    when: (app) =>
      app.overview().hosts.length > 0 || "Connect to a machine first. ^K “Connect” does it.",
    run: openIssueList,
  },
  {
    id: "forge.views",
    keys: ["o"],
    asksAtOnce: true,
    where: ["pulls:list", "issues:list"],
    hint: "other views",
    help: "open, yours, merged, saved views",
    when: (app) => pullList(app) !== null || issueList(app) !== null,
    run: (app) => (pullList(app) ?? issueList(app))?.views(),
  },
  // What the bar stands at comes first in `m`, then the whole.
  ...discussionActions,
  ...pullActions,
  ...guideActions,
  ...issueActions,
  ...linkActions,
];
