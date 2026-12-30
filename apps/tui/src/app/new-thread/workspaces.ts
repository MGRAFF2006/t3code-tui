/** Where a thread can work, as choices: for a new one, and for one that moves. */
import type { Branch, Workspace } from "../../client/areas/projects/types.ts";
import type { OptionGroup } from "../types.ts";

const mainOf = (branches: ReadonlyArray<Branch>) =>
  branches.find((branch) => branch.isDefault)?.name ?? "";
const currentOf = (branches: ReadonlyArray<Branch>) =>
  branches.find((branch) => branch.current)?.name ?? "";

export function workspaceWords(
  workspace: Workspace,
  branches: ReadonlyArray<Branch>,
): readonly [value: string, note: string] {
  if (workspace.kind === "project") return ["Current checkout", currentOf(branches)];
  if (workspace.kind === "existing")
    return ["Existing worktree", workspace.branch ?? workspace.path];
  const from = workspace.base ?? (mainOf(branches) || "the default branch");
  return ["New worktree", `from ${from}`];
}

export function workspaceValues(
  branches: ReadonlyArray<Branch>,
  /** null: none of them is where it is now. */
  now: Workspace | null,
  use: (workspace: Workspace) => void,
): OptionGroup["values"] {
  const main = mainOf(branches);
  /** The main branch has a row of its own, and its copy on the remote is the same choice. */
  const isMain = ({ name, isDefault, remote }: Branch) =>
    isDefault || (remote && main !== "" && name.endsWith(`/${main}`));
  const worktree = (base: string | null) => ({
    on: now?.kind === "worktree" && now.base === base,
    set: () => use({ kind: "worktree", base, fromOrigin: null }),
  });
  return [
    {
      key: "workspace:project",
      label: "Current checkout",
      note: currentOf(branches),
      on: now?.kind === "project",
      set: () => use({ kind: "project" }),
    },
    ...(branches.length > 0
      ? [
          {
            key: "workspace:worktree",
            label: "New worktree",
            note: `from ${main || "the default branch"}`,
            ...worktree(null),
          },
        ]
      : []),
    ...branches
      .filter((branch) => branch.worktree !== null && !branch.current)
      .map((branch) => ({
        key: `workspace:existing:${branch.name}`,
        label: `Worktree of ${branch.name}`,
        terms: "existing",
        on: now?.kind === "existing" && now.path === branch.worktree,
        set: () => use({ kind: "existing", path: branch.worktree!, branch: branch.name }),
      })),
    ...branches
      .filter((branch) => !isMain(branch))
      .map((branch) => ({
        key: `workspace:${branch.name}`,
        label: `New worktree from ${branch.name}`,
        terms: "branch",
        ...worktree(branch.name),
      })),
  ];
}
