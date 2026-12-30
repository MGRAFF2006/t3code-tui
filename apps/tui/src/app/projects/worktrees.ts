/** The worktrees of a project, those first that nothing keeps. */
import type { Worktree } from "../../client/areas/worktrees/types.ts";
import type { Project } from "../../client/types.ts";
import { quiet } from "../../ui/blocks/text.ts";
import { count } from "../format.ts";
import { createList } from "../list.ts";
import { shortFolder } from "../terminal/list.ts";
import type { ThreadList } from "../threads/page.ts";
import { whenBack } from "../back.ts";
import type { App, Page } from "../types.ts";

export interface WorktreePage extends Page {
  readonly environmentId: Project["environmentId"];
  readonly worktree: () => Worktree | null;
  readonly remove: () => void;
}

export function createWorktrees(app: App, project: Project): WorktreePage {
  const { environmentId, id } = project;
  let all: ReadonlyArray<Worktree> = [];
  let words = "Looking at each of them";
  const load = () =>
    app.client.worktrees(environmentId, id).then((found) => {
      if (found.ok) all = found.worktrees;
      words = found.ok ? "This project has no worktrees." : found.message;
      app.redraw("data");
    });
  void load();
  const stop = whenBack(app, environmentId, () => void load());

  const marked = () => all.find(({ path }) => path === list.mark()) ?? null;
  const enter = () => {
    const worktree = marked();
    if (!worktree) return;
    app.toList();
    (app.page() as ThreadList).narrow(worktree.branch);
  };
  const take = (worktree: Worktree, force: boolean) =>
    void app
      .act(() => app.client.removeWorktree(environmentId, id, worktree.path, { force }), {
        busy: `Removing the worktree of ${worktree.branch}`,
        say: `The worktree is gone. The branch ${worktree.branch} is still there.`,
      })
      .then(load);
  const remove = () => {
    const worktree = marked();
    if (!worktree) return;
    const { branch, keptBecause, changed, threads } = worktree;
    if (threads > 0) {
      app.fail(
        `${count(threads, "thread")} ${threads === 1 ? "works" : "work"} in it, and T3 keeps it for them. Enter shows ${threads === 1 ? "it" : "them"}.`,
      );
      return;
    }
    if (keptBecause === null && changed === false) {
      take(worktree, false);
      return;
    }
    app.open({
      kind: "choose",
      title: `Remove the worktree of ${branch}?`,
      text: [
        keptBecause ?? "Git could not tell whether everything in it is committed.",
        ...(changed === false ? [] : ["What is not committed is lost."]),
        "The branch stays.",
      ].join(" "),
      answers: [
        { key: "y", label: "Remove it all the same", run: () => take(worktree, true) },
        { key: "n", label: "Keep it", run: () => {} },
      ],
    });
  };

  const key = `worktrees:${environmentId}:${id}`;
  const list = createList(app, {
    id: key,
    items: () =>
      all.map((worktree) => ({
        kind: "row",
        key: worktree.path,
        icon: null,
        title: worktree.branch,
        tone: "normal",
        columns: [
          quiet(
            worktree.changed === null
              ? "not known"
              : worktree.changed
                ? "changed"
                : worktree.keptBecause === null
                  ? "can go"
                  : "kept",
          ),
          quiet(worktree.threads === 0 ? "" : count(worktree.threads, "thread")),
        ],
      })),
    empty: () => words,
    enter,
  });
  return {
    key,
    environmentId,
    worktree: marked,
    remove,
    title: () => ({ text: "Worktrees", more: [quiet(project.title)] }),
    places: () => ["worktrees", "read"],
    marked: () => (marked() ? ["worktree"] : []),
    hints: () =>
      marked()
        ? [
            "page.step",
            { id: "page.enter", label: "its threads" },
            "worktree.remove",
            "page.copy",
            "page.back",
          ]
        : ["page.back"],
    status: () => {
      const free = all.filter(({ keptBecause }) => keptBecause === null).length;
      return {
        left: free > 0 ? [quiet(`${free} can go`)] : [],
        right: all.length > 0 ? [quiet(count(all.length, "worktree"))] : [],
      };
    },
    body: list.body,
    foot: () => {
      const worktree = marked();
      return worktree
        ? [
            quiet(worktree.keptBecause ?? "Nothing in it would be lost."),
            quiet(`   ${shortFolder(worktree.path)}`),
          ]
        : [];
    },
    moves: {
      ...list.moves,
      copy: () => {
        const worktree = marked();
        if (worktree) app.copy(worktree.path, "Path");
      },
    },
    close: stop,
  };
}
