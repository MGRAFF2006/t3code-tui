/** Lets a thread go on in another folder. Nothing moves on the disk. */
import type { Branch, Workspace } from "../../client/areas/projects/types.ts";
import type { ThreadRow } from "../../client/types.ts";
import { withLayout } from "../new-thread/layout.ts";
import { projectOf } from "../new-thread/project.ts";
import { workspaceValues, workspaceWords } from "../new-thread/workspaces.ts";
import { padded } from "../../ui/blocks/text.ts";
import { SYMBOLS } from "../../ui/icons.ts";
import type { App } from "../types.ts";

export function openMove(app: App, row: ThreadRow): void {
  const project = projectOf(app, row);
  if (!project) {
    app.fail("The project of this thread is not known.");
    return;
  }
  const { environmentId, id } = project;
  let branches: ReadonlyArray<Branch> = [];
  let words = "Loading";
  void app.client.branches(environmentId, id).then((found) => {
    if (found.ok) branches = found.branches;
    words = found.ok ? "Nothing matches." : found.message;
    app.redraw("data");
  });
  const now: Workspace =
    row.worktree === null
      ? { kind: "project" }
      : { kind: "existing", path: row.worktree, branch: row.branch };
  const go = (to: Workspace) => {
    const move = () =>
      void app.act(() => app.client.moveThread(row.ref, to), {
        busy: "Moving the thread",
        say: `The thread works in ${workspaceWords(to, branches)
          .filter(Boolean)
          .join(" ")
          .replace(/^[A-Z]/u, (first) => `the ${first.toLowerCase()}`)} now.`,
      });
    if (to.kind === "worktree") void withLayout(app, environmentId, id, move, () => {});
    else move();
  };
  app.open({
    kind: "pick",
    title: "Where should this thread work?",
    placeholder: "Type to filter: a branch, worktree",
    enter: "move it there",
    get empty() {
      return words;
    },
    rows: (query) => {
      const wanted = query.toLowerCase().split(/\s+/u).filter(Boolean);
      return workspaceValues(branches, now, go)
        .filter(({ label, note, terms }) =>
          wanted.every((word) =>
            `${label} ${note ?? ""} ${terms ?? ""}`.toLowerCase().includes(word),
          ),
        )
        .map(({ key, label, note, on, set }) => ({
          key,
          before: [{ text: padded(on ? SYMBOLS.done : "", 2), style: { bold: true } }],
          title: label,
          bold: on,
          note,
          disabled: on ? "it is here" : null,
          run: set,
        }));
    },
  });
}
