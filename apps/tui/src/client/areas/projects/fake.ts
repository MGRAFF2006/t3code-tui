import { type EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import type { Project } from "../../types.ts";
import type { Branch, ProjectArea } from "./types.ts";

const branch = (name: string, rest: Partial<Branch> = {}): Branch => ({
  name,
  current: false,
  isDefault: false,
  remote: false,
  worktree: null,
  ...rest,
});
const BRANCHES = [
  branch("main", { current: true, isDefault: true }),
  branch("feat/penalty-keys", { worktree: "/home/mathis/.t3/worktrees/scoreboard/penalty-keys" }),
  branch("fix/golden-score"),
  branch("origin/release-2027", { remote: true }),
];

export const fakeProjectArea = (
  simulation: Simulation,
  projects: () => ReadonlyArray<Project>,
  add: (project: Project) => void,
): ProjectArea => ({
  branches: (environmentId, projectId, query = "") =>
    simulation.act("branches", environmentId, () =>
      projects().some((project) => project.id === projectId)
        ? {
            ok: true as const,
            isRepository: !projectId.startsWith("scratch"),
            branches: projectId.startsWith("scratch")
              ? []
              : BRANCHES.filter(({ name }) => name.includes(query.trim())),
          }
        : fail("This project is not on that machine any more."),
    ),
  scratch: (environmentId: EnvironmentId) =>
    simulation.act("scratch", environmentId, () => {
      const known = projects().find(
        (project) => project.scratch && project.environmentId === environmentId,
      );
      const id = known?.id ?? ProjectId.make(`scratch-${environmentId}`);
      if (!known)
        add({
          environmentId,
          id,
          title: "No project",
          path: "/home/mathis/.t3/scratch",
          scratch: true,
        });
      return { ok: true as const, projectId: id };
    }),
});
