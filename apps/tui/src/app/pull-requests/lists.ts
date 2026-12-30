/** The two lists, and how one is opened. */
import type { IssueRow, IssueSearch } from "../../client/areas/issues/types.ts";
import type { PullRequestRow, PullRequestSearch } from "../../client/areas/pulls/types.ts";
import type { App, Page } from "../types.ts";
import { openIssue } from "./issue-page.ts";
import {
  aboutIssue,
  ISSUE_COLUMNS,
  ISSUE_VIEWS,
  issueItem,
  issueSearchWords,
} from "./issue-rows.ts";
import { createListPage, type ForgeList } from "./list-page.ts";
import { openPull } from "./pull-page.ts";
import { aboutPull, PULL_COLUMNS, PULL_VIEWS, pullItem, pullSearchWords } from "./pull-rows.ts";

export const pullList = (app: App): ForgeList<PullRequestRow> | null =>
  app.page().places().includes("pulls") ? (app.page() as ForgeList<PullRequestRow>) : null;
export const issueList = (app: App): ForgeList<IssueRow> | null =>
  app.page().places().includes("issues") ? (app.page() as ForgeList<IssueRow>) : null;

function show(app: App, key: string, make: () => Page): void {
  if (app.page().key !== key) app.push(make());
}

export const openPullList = (app: App): void =>
  show(app, "pulls", () =>
    createListPage<PullRequestRow, PullRequestSearch>(app, {
      key: "pulls",
      place: "pulls",
      on: "pull",
      title: "Pull requests",
      one: "pull request",
      columns: PULL_COLUMNS,
      views: PULL_VIEWS,
      start: (search) => app.client.pullRequests(search),
      words: pullSearchWords,
      item: pullItem,
      about: aboutPull,
      open: ({ ref }) => void openPull(app, ref),
      nothing: "No pull request is open. m in the changes of a thread creates one.",
      placeholder: "Words, or label:bug author:kim draft:true",
      hints: [
        "page.step",
        "page.enter",
        "page.filter",
        "app.menu",
        "forge.views",
        "page.back",
        "pull.browser",
      ],
    }),
  );

export const openIssueList = (app: App): void =>
  show(app, "issues", () =>
    createListPage<IssueRow, IssueSearch>(app, {
      key: "issues",
      place: "issues",
      on: "issue",
      title: "Issues",
      one: "issue",
      columns: ISSUE_COLUMNS,
      views: ISSUE_VIEWS,
      start: (search) => app.client.issues(search),
      words: issueSearchWords,
      item: issueItem,
      about: aboutIssue,
      open: ({ ref }) => void openIssue(app, ref),
      nothing: "No issue is open. ^K “New issue” writes one.",
      placeholder: "Words, or label:bug author:kim",
      hints: [
        "page.step",
        "page.enter",
        "page.filter",
        "app.menu",
        "forge.views",
        "page.back",
        "issue.browser",
      ],
    }),
  );
