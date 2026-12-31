/** The keys of the diff page, and the way to it. */
import type { Action, App } from "../types.ts";
import { begunOf, openBegun } from "./begun-list.ts";
import type { DiffPage } from "./page.ts";
import { openDiff } from "./open.ts";
import { openDisplay } from "./display.ts";

const READ = ["diff:read"];

const diffOf = (app: App): DiffPage | null => {
  const page = app.page();
  return page.places().includes("diff") ? (page as DiffPage) : null;
};
const onDiff = (test: (page: DiffPage) => boolean | string) => (app: App) => {
  const page = diffOf(app);
  return page === null ? false : test(page);
};
const withDiff = (run: (page: DiffPage, app: App) => void) => (app: App) => {
  const page = diffOf(app);
  if (page) run(page, app);
};
const hasFile = onDiff((page) => page.file() !== null);

export const diffActions: ReadonlyArray<Action> = [
  {
    id: "page.diff",
    name: (app) => (diffOf(app) ? "Leave the diff" : "Show the diff"),
    terms: ["changes", "review", "files"],
    keys: ["ctrl+d"],
    hint: "diff",
    help: "diff, and back",
    when: (app) =>
      app.page().thread?.() != null || "Open a thread first. Its changes are shown here.",
    run: (app) => {
      if (diffOf(app)) {
        app.leave(app.page());
        return;
      }
      const ref = app.page().thread?.();
      if (ref) openDiff(app, ref);
    },
  },
  {
    id: "diff.comment",
    name: "Comment on this line",
    keys: ["i"],
    atOnce: true,
    where: READ,
    on: "file",
    hint: "comment",
    help: "comment on the line",
    when: onDiff((page) => page.file() !== null && page.comment() === null),
    run: withDiff((page) => page.writing.begin()),
  },
  {
    id: "comment.edit",
    name: "Change the comment",
    keys: ["e"],
    where: READ,
    on: "comment",
    hint: "edit",
    help: "change your comment",
    when: onDiff((page) => page.comment() !== null),
    run: withDiff((page) => page.writing.edit()),
  },
  {
    id: "comment.remove",
    name: "Remove the comment",
    keys: ["x"],
    where: READ,
    on: "comment",
    hint: "remove",
    help: "remove your comment",
    when: onDiff((page) => page.comment() !== null),
    run: withDiff((page) => page.writing.remove()),
  },
  {
    id: "comment.begun",
    name: "Comments not finished",
    terms: ["half-written", "begun", "review"],
    on: "diff",
    when: (app) => begunOf(app).length > 0,
    run: (app) =>
      openBegun(app, (name) => {
        const page = diffOf(app);
        return page === null ? null : page.goToBegun(name);
      }),
  },
  {
    id: "diff.out",
    name: (app) => {
      const page = diffOf(app);
      const file = page?.file();
      return file && page?.isOut(file)
        ? "Take the file into the commit"
        : "Leave the file out of the commit";
    },
    keys: ["v"],
    where: READ,
    on: "file",
    hint: "in or out",
    help: "file in the commit or not",
    when: onDiff((page) => page.source().kind === "working" && page.file() !== null),
    run: withDiff((page) => page.act.takeOut()),
  },
  {
    id: "diff.all",
    name: "Open or close all files",
    keys: ["a"],
    atOnce: true,
    where: READ,
    on: "diff",
    help: "open or close all files",
    when: hasFile,
    run: withDiff((page) => page.act.allFiles()),
  },
  {
    id: "diff.hunk",
    keys: ["shift+n", "shift+p"],
    atOnce: true,
    shown: "N P",
    where: READ,
    help: "next, previous part",
    when: hasFile,
    run: (app, key) => diffOf(app)?.act.hunk(key === "shift+p" ? -1 : 1),
  },
  {
    id: "diff.extend",
    keys: ["shift+up", "shift+down"],
    shown: "Shift+↑↓",
    where: READ,
    help: "several lines",
    when: hasFile,
    run: (app, key) => diffOf(app)?.act.extend(key === "shift+up" ? -1 : 1),
  },
  {
    id: "diff.whole",
    name: "Show the whole file",
    terms: ["context", "expand"],
    where: READ,
    on: "file",
    when: hasFile,
    run: withDiff((page) => page.act.wholeFile()),
  },
  {
    id: "diff.copyPath",
    name: "Copy path",
    where: READ,
    on: "file",
    when: hasFile,
    run: withDiff((page) => page.act.copyPath()),
  },
  {
    id: "diff.copyPatch",
    name: "Copy the patch of this file",
    where: READ,
    on: "file",
    when: hasFile,
    run: withDiff((page) => page.act.copyPatch(false)),
  },
  {
    id: "diff.copyAll",
    name: "Copy the whole patch",
    where: READ,
    on: "diff",
    when: hasFile,
    run: withDiff((page) => page.act.copyPatch(true)),
  },
  {
    id: "diff.sources",
    name: "Show other changes",
    terms: ["turn", "uncommitted", "branch", "commit", "compare", "repository"],
    keys: ["o"],
    asksAtOnce: true,
    where: READ,
    on: "diff",
    hint: "other changes",
    help: "turn, branch, commit",
    when: onDiff(() => true),
    run: withDiff((page) => page.act.sources()),
  },
  {
    id: "diff.refresh",
    name: "Read the changes again",
    terms: ["refresh", "reload"],
    where: READ,
    on: "diff",
    when: onDiff(() => true),
    run: withDiff((page) => page.act.refresh()),
  },
  {
    id: "diff.display",
    name: "How changes are shown",
    terms: ["split", "stacked", "side by side", "whitespace", "diff"],
    on: "diff",
    run: (app) => openDisplay(app, () => diffOf(app)?.again()),
  },
];
