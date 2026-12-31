/** What Git can do, by name. On the diff of uncommitted changes `m` lists it, everywhere else Ctrl+K has it. */
import type { GitState } from "../../client/areas/git/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { DiffPage } from "../diff/page.ts";
import { openDiff } from "../diff/open.ts";
import { projectOf } from "../new-thread/project.ts";
import { needing } from "../rights.ts";
import { toBox } from "../to-box.ts";
import type { Action, App, Possible } from "../types.ts";
import { browse } from "../browse.ts";
import { openSwitch } from "./branches.ts";
import { type After, confirmed, openCommit } from "./commit.ts";
import { openPullRequest } from "./pull-request.ts";
import { openBranchPull } from "../pull-requests/links.ts";
import { type Repository, withRepository } from "./repository.ts";

const diffOf = (app: App): DiffPage | null => {
  const page = app.page();
  return page.places().includes("diff") ? (page as DiffPage) : null;
};
const SEVERAL = "This folder holds several repositories. o picks the one to work on.";
const refOf = (app: App): ThreadRef | null => app.page().thread?.() ?? null;

const NO_REPOSITORY = "This folder has no Git repository. “Make it a repository” in m makes one.";

/** Says why not when that is known. Away from the diff page it only turns out when the action runs. */
const possible =
  (reason: (state: GitState) => string | null) =>
  (app: App): Possible => {
    if (refOf(app) === null) return false;
    const state = diffOf(app)?.repository.state();
    if (!state || state.loading) return true;
    if (state.running) return `${state.running.label.replace(/\.+$/u, "")} is still running.`;
    if (!state.repository) return diffOf(app)?.several() ? SEVERAL : NO_REPOSITORY;
    return reason(state) ?? true;
  };
const unavailable = (does: GitState["steps"][number]["does"]) => (state: GitState) => {
  const why = state.steps.find((step) => step.does === does)?.unavailable ?? null;
  // What T3 says about the remote is only true once that has answered.
  return why !== null && state.asking && does !== "commit"
    ? "The remote is being asked. It takes a moment."
    : why;
};

const withGit =
  (
    reason: (state: GitState) => string | null,
    use: (app: App, ref: ThreadRef, repository: Repository) => Promise<unknown> | void,
  ) =>
  (app: App) => {
    const ref = refOf(app);
    if (!ref) return;
    withRepository(app, diffOf(app)?.where ?? ref, (repository) => {
      const state = repository.state();
      const why = state.repository ? reason(state) : NO_REPOSITORY;
      if (why !== null) {
        app.fail(why);
        return;
      }
      return use(app, ref, repository);
    });
  };
/** Until a sheet is closed or what it began is done. */
const until = (open: (close: () => void) => void) => new Promise<void>((resolve) => open(resolve));

/** What was written is kept for each repository of a thread. */
const key = (app: App, ref: ThreadRef) =>
  `${ref.environmentId}:${ref.threadId}:${diffOf(app)?.where.repository ?? ""}`;

const commit = (after: After) =>
  withGit(unavailable("commit"), (app, ref, repository) => {
    const page = diffOf(app);
    const working = page?.source().kind === "working" ? page : null;
    // Nobody commits what they have not had before their eyes.
    if (!page) openDiff(app, ref, { kind: "working" });
    else if (!working) {
      const { repository: other } = page.where;
      page.show({ kind: "working", ...(other !== undefined && { repository: other }) });
    }
    const files = working?.included() ?? null;
    if (files?.length === 0) {
      app.fail("Every file was taken out. v takes one in again.");
      return;
    }
    return until((close) =>
      openCommit(app, {
        key: key(app, ref),
        environmentId: ref.environmentId,
        repository,
        files,
        counts: working?.counts() ?? {
          going: repository.state().files.length,
          all: repository.state().files.length,
        },
        after,
        close,
        done: () => working?.committed(),
      }),
    );
  });

const push = withGit(unavailable("push"), (app, _ref, repository) =>
  until((close) => {
    let begun = false;
    confirmed(
      app,
      repository.state(),
      "push",
      (onNewBranch) => {
        begun = true;
        void repository
          .run("Pushing", (git) => git.run("push", onNewBranch ? { onNewBranch } : {}))
          .finally(close);
      },
      () => {
        if (!begun) close();
      },
    );
  }),
);

const createPullRequest = withGit(
  (state) =>
    state.pullRequest?.state === "open"
      ? `There is one already: #${state.pullRequest.number} ${state.pullRequest.title}`
      : unavailable("create_pr")(state),
  (app, ref, repository) =>
    until((close) => openPullRequest(app, ref.environmentId, key(app, ref), repository, close)),
);

export const gitActions: ReadonlyArray<Action> = needing(
  {
    "git.commit": "source-control:write",
    "git.commitPush": "source-control:write",
    "git.push": "source-control:write",
    "git.pull": "source-control:write",
    "git.switch": "source-control:write",
    "git.pullRequest": "source-control:write",
    "git.publish": "source-control:write",
    "git.init": "source-control:write",
    "git.askMerge": "orchestration:operate",
  },
  [
    {
      id: "git.commit",
      name: "Commit",
      terms: ["save", "git"],
      on: "diff",
      hint: "commit",
      when: possible(unavailable("commit")),
      run: commit("commit"),
    },
    {
      id: "git.commitPush",
      name: "Commit and push",
      terms: ["git"],
      on: "diff",
      when: possible(
        (state) =>
          unavailable("commit")(state) ?? (state.remote ? null : "There is no remote to push to."),
      ),
      run: commit("commit_push"),
    },
    {
      id: "git.push",
      name: "Push",
      terms: ["git", "upload"],
      on: "diff",
      when: possible(unavailable("push")),
      run: push,
    },
    {
      id: "git.pull",
      name: "Pull",
      terms: ["git", "update"],
      on: "diff",
      when: possible((state) =>
        state.tracked || state.asking ? null : "This branch is not on the remote yet.",
      ),
      run: withGit(
        (state) => (state.tracked || state.asking ? null : "This branch is not on the remote yet."),
        (_app, _ref, repository) => repository.run("Pulling", (git) => git.pull()),
      ),
    },
    {
      id: "git.askMerge",
      name: "Let the agent bring both sides together",
      terms: ["merge", "rebase", "conflict", "diverged", "pull", "git"],
      on: "diff",
      // T3 only pulls when nothing has to be merged.
      when: (app) => {
        const state = diffOf(app)?.repository.state();
        return state !== undefined && state.ahead > 0 && state.behind > 0;
      },
      run: (app) => {
        const page = diffOf(app);
        const ref = refOf(app);
        if (!page || !ref) return;
        const { branch } = page.repository.state();
        const text = `The branch ${branch ?? "here"} and its counterpart on the remote both have new commits. Merge the remote's commits into it, resolve the conflicts so that both sides keep what they meant, and run the tests.`;
        const { draft } = page;
        draft.set(draft.get().trim() === "" ? text : `${draft.get().trimEnd()}\n\n${text}`);
        toBox(app, ref, "The message is in the box. Nothing is sent yet.");
      },
    },
    {
      id: "git.switch",
      name: "Switch branch",
      terms: ["checkout", "create branch", "new branch", "git"],
      on: "diff",
      when: possible(() => null),
      run: withGit(
        () => null,
        (app, ref, repository) =>
          until((close) => openSwitch(app, diffOf(app)?.where ?? ref, repository, close)),
      ),
    },
    {
      id: "git.pullRequest",
      name: "Create pull request",
      terms: ["pr", "review", "git"],
      on: "diff",
      when: possible((state) =>
        state.pullRequest?.state === "open"
          ? `There is one already: #${state.pullRequest.number}`
          : unavailable("create_pr")(state),
      ),
      run: createPullRequest,
    },
    openBranchPull,
    {
      id: "git.openPullRequest",
      name: (app) => {
        const pull = diffOf(app)?.repository.state().pullRequest;
        return pull ? `Open pull request #${pull.number} in the browser` : "";
      },
      terms: ["pr"],
      keys: ["b"],
      where: ["diff:read"],
      on: "diff",
      help: "pull request in the browser",
      when: (app) => diffOf(app)?.repository.state().pullRequest != null,
      run: (app) => {
        const pull = diffOf(app)?.repository.state().pullRequest;
        if (pull) browse(app, pull.url);
      },
    },
    {
      id: "git.publish",
      name: "Publish repository",
      terms: ["github", "remote", "git"],
      on: "diff",
      when: possible((state) => (state.remote ? "This repository has a remote already." : null)),
      run: withGit(
        (state) => (state.remote ? "This repository has a remote already." : null),
        (app, ref, repository) =>
          until(
            (close) =>
              void import("./publish.ts").then(({ openPublish }) =>
                openPublish(app, projectOf(app, app.rowOf(ref))?.title ?? "", repository, close),
              ),
          ),
      ),
    },
    {
      id: "git.init",
      name: "Make it a repository",
      terms: ["git", "init"],
      on: "diff",
      when: (app) => {
        const page = diffOf(app);
        const state = page?.repository.state();
        return state !== undefined && !state.loading && !state.repository && !page?.several();
      },
      run: (app) => {
        const repository = diffOf(app)?.repository;
        if (!repository) return;
        void repository
          .run("Creating a repository", async (git) => {
            const made = await git.init();
            return made.ok
              ? { ok: true, title: "This folder is a repository now.", detail: null, url: null }
              : made;
          })
          .then(() => diffOf(app)?.act.refresh());
      },
    },
  ],
);
