import { filledPage } from "./page.ts";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { Git, GitArea, GitDone, GitState } from "./types.ts";

const START: GitState = {
  loading: false,
  problem: null,
  repository: true,
  branch: "fix/golden-score",
  onDefaultBranch: false,
  tracked: true,
  asking: false,
  remote: true,
  ahead: 1,
  behind: 0,
  files: [
    { path: "src/timer/timer.ts", additions: 12, deletions: 4 },
    { path: "src/timer/timer.test.ts", additions: 31, deletions: 0 },
    { path: "docs/Zeitmessung.md", additions: 3, deletions: 0 },
  ],
  additions: 46,
  deletions: 4,
  pullRequest: null,
  next: { label: "Commit, push & PR", does: "commit_push_pr", hint: null },
  steps: [],
  confirm: {},
  running: null,
};
const PULL_REQUEST = {
  number: 41,
  title: "fix(timer): keep the exact rest",
  url: "https://github.com/example/scoreboard/pull/41",
  state: "open",
  draft: false,
} as const;
const CLEAN = "Worktree is clean. Make changes before committing.";

/** The few rules a page needs to change visibly. The real ones are T3's. */
function settled(state: GitState): GitState {
  const dirty = state.files.length > 0;
  const { ahead, behind, pullRequest, onDefaultBranch, branch } = state;
  const sum = (key: "additions" | "deletions") =>
    state.files.reduce((total, file) => total + file[key], 0);
  return {
    ...state,
    additions: sum("additions"),
    deletions: sum("deletions"),
    next: dirty
      ? pullRequest || onDefaultBranch
        ? { label: "Commit & push", does: "commit_push", hint: null }
        : { label: "Commit, push & PR", does: "commit_push_pr", hint: null }
      : behind > 0
        ? { label: "Pull", does: "pull", hint: null }
        : ahead > 0
          ? { label: "Push", does: "push", hint: null }
          : pullRequest
            ? { label: "View PR", does: "open_pr", hint: null }
            : {
                label: "Commit",
                does: null,
                hint: "Branch is up to date. No action needed.",
              },
    steps: [
      { does: "commit", label: "Commit", unavailable: dirty ? null : CLEAN },
      {
        does: "push",
        label: "Push",
        unavailable: dirty
          ? "Commit or stash local changes before pushing."
          : ahead > 0
            ? null
            : "No local commits to push.",
      },
      pullRequest
        ? { does: "open_pr", label: "View PR", unavailable: null }
        : { does: "create_pr", label: "Create PR", unavailable: null },
    ],
    confirm: onDefaultBranch
      ? {
          push: {
            title: "Push to default branch?",
            text: `This action will push local commits on "${branch}". You can continue on this branch or create a feature branch and run the same action there.`,
            proceed: `Push to ${branch}`,
          },
        }
      : {},
  };
}

/** One repository for each place. A failing push hook: `failNext("git.push", "…")`. */
export function fakeGit(simulation: Simulation): GitArea {
  const states = new Map<string, Source<GitState>>();
  return {
    git: (place): Git => {
      const { environmentId } = place;
      const key = JSON.stringify(place);
      const state = states.get(key) ?? createSignal(settled(START));
      states.set(key, state);
      const change = (patch: Partial<GitState>) =>
        state.set(settled({ ...state.get(), ...patch, running: null }));
      const during = async <A extends { readonly ok: boolean }>(
        action: string,
        label: string,
        work: () => A,
      ) => {
        if (state.get().running) return fail("Something else is running in this repository.");
        state.set({
          ...state.get(),
          running: { label, hook: null, output: null, startedAt: 0, canCancel: action === "push" },
        });
        const result = await simulation.act(`git.${action}`, environmentId, work);
        state.set({ ...state.get(), running: null });
        return result;
      };
      const said = (title: string, url: string | null = null): GitDone => ({
        ok: true,
        title,
        detail: null,
        url,
      });
      const ok: Result = { ok: true };
      return {
        get: state.get,
        subscribe: state.subscribe,
        pullRequestPage: async ({ title, text }) => {
          const { branch } = state.get();
          if (title.trim() === "") return fail("A pull request needs a title.");
          if (branch === null || state.get().onDefaultBranch)
            return fail("Switch to a branch of its own first.");
          const page = filledPage(
            { forge: "github", web: "https://github.com/humunkulud/scoreboard" },
            branch,
            { title, text },
          )!;
          return during("page", "Pushing", () => {
            change({ ahead: 0, tracked: true });
            return { ok: true as const, ...page };
          });
        },
        run: async (action, { message, files, onNewBranch } = {}) => {
          if (files?.length === 0) return fail("Choose at least one file to commit.");
          if (action.startsWith("commit")) {
            const committed = await during("commit", "Committing...", () => {
              const now = state.get();
              if (now.files.length === 0) return fail(CLEAN);
              change({
                files: files ? now.files.filter(({ path }) => !files.includes(path)) : [],
                ahead: now.ahead + 1,
                ...(onNewBranch ? { branch: "feature/new-work", onDefaultBranch: false } : {}),
              });
              return ok;
            });
            if (!committed.ok || action === "commit")
              return committed.ok ? said(`Committed ${message ?? "the changes"}`) : committed;
          }
          const pushed = await during("push", "Pushing...", () => {
            change({ ahead: 0, tracked: true });
            return ok;
          });
          if (!pushed.ok || !action.endsWith("pr"))
            return pushed.ok ? said(`Pushed to origin/${state.get().branch}`) : pushed;
          return during("create_pr", "Creating PR...", () => {
            change({ pullRequest: PULL_REQUEST });
            return said("Created PR #41", PULL_REQUEST.url);
          });
        },
        cancel: () => {},
        pull: () =>
          during("pull", "Pulling", () => {
            change({ behind: 0 });
            return said(`Pulled ${state.get().branch}`);
          }),
        switchTo: (branch) =>
          during("switch", `Switching to ${branch}`, () => {
            change({ branch, onDefaultBranch: branch === "main", ahead: 0, pullRequest: null });
            return ok;
          }),
        createBranch: (name) =>
          during("branch", `Creating ${name}`, () => {
            change({ branch: name, onDefaultBranch: false, tracked: false, pullRequest: null });
            return ok;
          }),
        init: () =>
          during("init", "Creating a repository", () => {
            change({ repository: true, branch: "main", onDefaultBranch: true });
            return ok;
          }),
        hosts: () =>
          simulation.act("git.hosts", environmentId, () => ({
            ok: true as const,
            hosts: [
              { id: "github", label: "GitHub", account: "humunkulud", unavailable: null },
              {
                id: "gitlab",
                label: "GitLab",
                account: null,
                unavailable: "Run `glab auth login` on that machine first.",
              },
            ],
          })),
        publish: ({ repository }) =>
          during("publish", "Publishing", () => {
            change({ remote: true, tracked: true, ahead: 0 });
            return said(`Published ${repository}`, `https://github.com/${repository}`);
          }),
        refresh: () => simulation.act("git.refresh", environmentId, () => ok),
        close: () => {},
      };
    },
  };
}
