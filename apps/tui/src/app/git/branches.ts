/** Picks a branch, by typing. For switching, creating and comparing. */
import type { Branch } from "../../client/areas/projects/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { App, PickRow } from "../types.ts";
import { projectOf } from "../new-thread/project.ts";
import type { Repository } from "./repository.ts";

export function pickBranch(
  app: App,
  ref: ThreadRef,
  input: {
    readonly title: string;
    readonly enter: string;
    readonly choose: (name: string) => void;
    /** Offers what was typed as a new branch. */
    readonly create?: (name: string) => void;
    readonly closed?: () => void;
    /** The branch of the thread's own folder, which can be another one than the project's. */
    readonly current: string | null;
  },
): void {
  const project = projectOf(app, app.rowOf(ref));
  if (!project) {
    app.fail("The project of this thread is not known until its machine is connected.");
    input.closed?.();
    return;
  }
  let asked: string | null = null;
  let branches: ReadonlyArray<Branch> = [];
  let words = "Loading";
  const ask = (query: string) => {
    asked = query;
    void app.client
      .branches(project.environmentId, project.id, query || undefined)
      .then((found) => {
        if (asked !== query) return;
        branches = found.ok ? found.branches : [];
        words = found.ok
          ? found.isRepository
            ? "No branch matches."
            : "This folder has no Git repository."
          : found.message;
        app.redraw("data");
      });
  };
  app.open({
    kind: "pick",
    title: input.title,
    placeholder: input.create ? "A branch, or the name of a new one" : "Type to filter",
    enter: input.enter,
    long: true,
    get empty() {
      return words;
    },
    total: () => branches.length,
    ...(input.closed && { closed: input.closed }),
    rows: (query) => {
      const name = query.trim();
      if (asked !== name) ask(name);
      const rows = branches.map((branch): PickRow => ({
        key: branch.name,
        title: branch.name,
        bold: branch.name === input.current,
        note: [
          branch.name === input.current ? "you are here" : "",
          branch.isDefault ? "the main branch" : "",
          branch.remote ? "on the remote" : "",
          branch.worktree && branch.name !== input.current ? "open in another folder" : "",
        ]
          .filter(Boolean)
          .join(", "),
        run: () => input.choose(branch.name),
      }));
      const { create } = input;
      return create && name !== "" && !branches.some((branch) => branch.name === name)
        ? [
            ...rows,
            { key: "new", title: `Create ${name}`, note: "from here", run: () => create(name) },
          ]
        : rows;
    },
  });
}

/** Switches, or creates what does not exist yet. */
export function openSwitch(
  app: App,
  ref: ThreadRef,
  repository: Repository,
  close: () => void,
): void {
  let chosen = false;
  const run = (
    words: string,
    name: string,
    work: () => ReturnType<Repository["git"]["switchTo"]>,
  ) => {
    chosen = true;
    void repository
      .run(words, async () => {
        const result = await work();
        return result.ok ? { ok: true, title: `On ${name}`, detail: null, url: null } : result;
      })
      .finally(close);
  };
  pickBranch(app, ref, {
    title: "Switch branch",
    enter: "switch",
    current: repository.state().branch,
    choose: (name) => run(`Switching to ${name}`, name, () => repository.git.switchTo(name)),
    create: (name) => run(`Creating ${name}`, name, () => repository.git.createBranch(name)),
    // The choice runs right after the sheet is gone.
    closed: () =>
      queueMicrotask(() => {
        if (!chosen) close();
      }),
  });
}
