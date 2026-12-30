/** Pull requests and issues that belong to a thread: the way there, linking, unlinking, watching. */
import type { LinkedIssue } from "../../client/areas/issues/types.ts";
import type { LinkedPullRequest } from "../../client/areas/pulls/types.ts";
import type { ThreadHandle } from "../../client/types.ts";
import type { Conversation } from "../conversation/types.ts";
import type { DiffPage } from "../diff/page.ts";
import type { Action, App } from "../types.ts";
import { openIssue } from "./issue-page.ts";
import { followPull, openPullAt } from "./pull-page.ts";

const threadOf = (app: App): ThreadHandle | null => {
  const page = app.page();
  return page.places().includes("conversation") ? (page as Conversation).desk.handle : null;
};
const pullsOf = (app: App) => threadOf(app)?.get().pullRequests ?? [];
const issuesOf = (app: App) => threadOf(app)?.get().issues ?? [];

/** The pull request of the branch whose changes are open. */
function branchPull(app: App) {
  const page = app.page();
  const pull = page.places().includes("diff")
    ? (page as DiffPage).repository.state().pullRequest
    : null;
  const thread = page.thread?.();
  const projectId = thread && app.rowOf(thread)?.projectId;
  // `/owner/name/pull/4`, `/group/name/-/merge_requests/4`
  const repository =
    pull && URL.canParse(pull.url)
      ? /^\/(.+?)\/(?:-\/)?[^/]+\/\d+\/?$/u.exec(new URL(pull.url).pathname)?.[1]
      : undefined;
  return pull && projectId && repository !== undefined
    ? { from: { environmentId: thread.environmentId, projectId }, pull: { ...pull, repository } }
    : null;
}

function choose<A extends { readonly key: string; readonly title: string }>(
  app: App,
  title: string,
  enter: string,
  all: ReadonlyArray<A>,
  number: (each: A) => string,
  run: (each: A) => void,
): void {
  const [only, ...others] = all;
  if (only && others.length === 0) {
    run(only);
    return;
  }
  app.open({
    kind: "pick",
    title,
    placeholder: "Type to filter",
    enter,
    rows: (query) =>
      all
        .filter((each) =>
          `${number(each)} ${each.title}`.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .map((each) => ({
          key: each.key,
          title: `${number(each)} ${each.title}`,
          run: () => run(each),
        })),
  });
}
const pullNumber = ({ ref }: LinkedPullRequest) => `#${ref.number}`;
const issueNumber = ({ number }: LinkedIssue) => number;

const named = (words: string, all: ReadonlyArray<string>, many: string) =>
  all.length === 1 ? `${words} ${all[0]}` : many;

function ask(
  app: App,
  title: string,
  placeholder: string,
  link: (handle: ThreadHandle, text: string) => ReturnType<ThreadHandle["linkIssue"]>,
): void {
  const handle = threadOf(app);
  if (!handle) return;
  app.open({
    kind: "ask",
    title,
    placeholder,
    enter: "link",
    run: (text) => {
      if (text.trim() === "") return "Paste its address first.";
      return app.enter(() => link(handle, text.trim()), { say: "Linked.", busy: "Linking" });
    },
  });
}

export function watch(app: App, handle: ThreadHandle, pull: LinkedPullRequest): void {
  void app.act(() => handle.watchPullRequest(pull.key, !pull.watched), {
    say: pull.watched
      ? "Not watched any more."
      : "Watched. The agent goes on when checks end or somebody says something.",
  });
}

/** Stands with the other actions of Git, before the one for the browser. */
export const openBranchPull: Action = {
  id: "diff.pull",
  name: (app) => `Open pull request #${branchPull(app)?.pull.number}`,
  terms: ["pr", "review", "merge"],
  on: "diff",
  when: (app) => branchPull(app) !== null,
  run: (app) => {
    const found = branchPull(app);
    if (found) openPullAt(app, found.from, found.pull);
  },
};

export const linkActions: ReadonlyArray<Action> = [
  {
    id: "thread.pull",
    name: (app) =>
      named(
        "Open pull request",
        pullsOf(app).map(pullNumber),
        "Open a pull request of this thread",
      ),
    terms: ["pr", "review", "merge"],
    when: (app) => pullsOf(app).length > 0,
    run: (app) =>
      choose(
        app,
        "Pull requests of this thread",
        "open",
        pullsOf(app),
        pullNumber,
        ({ ref, url }) => {
          followPull(app, ref, url);
        },
      ),
  },
  {
    // Its own page has the real one. Elsewhere it says where they are, so that nobody ends in a setting about cleanup.
    id: "thread.artifacts",
    name: "Artifacts",
    terms: ["artifact", "report", "preview", "files"],
    when: (app) => {
      const own = app.table.find("pull.artifacts");
      return own === undefined || app.table.possible(own) === false;
    },
    run: (app) => {
      const page = app
        .page()
        .places()
        .some((place) => /^(?:pull|review):/u.test(place));
      if (page) app.say("This pull request has no artifacts that can be read here.");
      else if (pullsOf(app).length === 0)
        app.say("Artifacts belong to a pull request, and none is linked here.");
      else {
        app.table.run("thread.pull");
        app.say("Its artifacts are in m on the page of the pull request.");
      }
    },
  },
  {
    id: "thread.watchPull",
    name: (app) => {
      const [only, ...others] = pullsOf(app);
      return others.length === 0 && only?.watched
        ? `Stop watching pull request ${pullNumber(only)}`
        : named("Watch pull request", pullsOf(app).map(pullNumber), "Watch a pull request");
    },
    terms: ["pr", "checks", "babysit", "wake"],
    when: (app) => pullsOf(app).some(({ state }) => state === "open"),
    run: (app) => {
      const handle = threadOf(app);
      if (!handle) return;
      const open = pullsOf(app).filter(({ state }) => state === "open");
      choose(app, "Watch, or stop watching", "watch", open, pullNumber, (pull) =>
        watch(app, handle, pull),
      );
    },
  },
  {
    id: "thread.linkPull",
    name: "Link a pull request to this thread",
    terms: ["pr", "add"],
    when: (app) => threadOf(app) !== null,
    run: (app) =>
      ask(
        app,
        "Link a pull request",
        "Its address, or its number in this repository",
        (handle, text) => handle.linkPullRequest(text),
      ),
  },
  {
    id: "thread.unlinkPull",
    name: (app) =>
      named("Unlink pull request", pullsOf(app).map(pullNumber), "Unlink a pull request"),
    terms: ["pr", "remove"],
    when: (app) => pullsOf(app).length > 0,
    run: (app) => {
      const handle = threadOf(app);
      if (!handle) return;
      choose(app, "Unlink a pull request", "unlink", pullsOf(app), pullNumber, ({ key, url }) => {
        void app.act(() => handle.unlinkPullRequest(key), {
          say: "Unlinked. ^Z undoes",
          undo: () => handle.linkPullRequest(url),
        });
      });
    },
  },
  {
    id: "thread.issue",
    name: (app) =>
      named("Open issue", issuesOf(app).map(issueNumber), "Open an issue of this thread"),
    terms: ["ticket"],
    when: (app) => issuesOf(app).length > 0,
    run: (app) =>
      choose(app, "Issues of this thread", "open", issuesOf(app), issueNumber, ({ ref }) => {
        openIssue(app, ref);
      }),
  },
  {
    id: "thread.linkIssue",
    name: "Link an issue to this thread",
    terms: ["ticket", "add"],
    when: (app) => threadOf(app) !== null,
    run: (app) =>
      ask(app, "Link an issue", "Its address", (handle, text) => handle.linkIssue(text)),
  },
  {
    id: "thread.unlinkIssue",
    name: (app) => named("Unlink issue", issuesOf(app).map(issueNumber), "Unlink an issue"),
    terms: ["ticket", "remove"],
    when: (app) => issuesOf(app).length > 0,
    run: (app) => {
      const handle = threadOf(app);
      if (!handle) return;
      choose(app, "Unlink an issue", "unlink", issuesOf(app), issueNumber, ({ key, url }) => {
        void app.act(() => handle.unlinkIssue(key), {
          say: "Unlinked. ^Z undoes",
          undo: () => handle.linkIssue(url),
        });
      });
    },
  },
];
