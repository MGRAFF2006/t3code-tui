import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import type { ThreadRef, ThreadRow } from "../../types.ts";
import type { Worktree, WorktreeArea } from "./types.ts";

const ROOT = "/home/mathis/.t3/worktrees/scoreboard";

export function fakeWorktrees(
  simulation: Simulation,
  world: {
    readonly threads: () => ReadonlyArray<ThreadRow>;
    readonly move: (
      ref: ThreadRef,
      to: { worktree: string | null; branch: string | null },
    ) => boolean;
    readonly working: (ref: ThreadRef) => boolean;
  },
): WorktreeArea {
  let own: ReadonlyArray<{ path: string; branch: string; changed: boolean; unpushed: number }> = [
    { path: `${ROOT}/penalty-keys`, branch: "feat/penalty-keys", changed: true, unpushed: 0 },
    { path: `${ROOT}/old-font`, branch: "try/old-font", changed: false, unpushed: 0 },
    { path: `${ROOT}/golden-score`, branch: "fix/golden-score", changed: false, unpushed: 2 },
  ];
  const list = (projectId: ProjectId): ReadonlyArray<Worktree> =>
    projectId !== "scoreboard"
      ? []
      : own
          .map(({ path, branch, changed, unpushed }) => {
            const threads = world.threads().filter(({ worktree }) => worktree === path).length;
            const reasons = [
              changed ? "changes that are not committed" : null,
              unpushed > 0 ? `${unpushed} commits that are not pushed` : null,
              threads > 0 ? `${threads} thread${threads === 1 ? "" : "s"} in it` : null,
            ].filter((reason) => reason !== null);
            const keptBecause = reasons.length > 0 ? `It has ${reasons.join(", ")}.` : null;
            return { path, branch, threads, changed, keptBecause };
          })
          .toSorted(
            (left, right) => Number(left.keptBecause !== null) - Number(right.keptBecause !== null),
          );
  return {
    worktrees: (environmentId, projectId) =>
      simulation.act("worktrees", environmentId, () => ({
        ok: true as const,
        worktrees: list(projectId),
      })),
    removeWorktree: (environmentId, projectId, path, { force = false } = {}) =>
      simulation.act("removeWorktree", environmentId, () => {
        const found = list(projectId).find((worktree) => worktree.path === path);
        if (!found) return fail("This worktree is not there any more.");
        if (!force && found.keptBecause !== null) return fail(found.keptBecause);
        own = own.filter((worktree) => worktree.path !== path);
        return { ok: true as const };
      }),
    moveThread: (ref, to) =>
      simulation.act("moveThread", ref.environmentId, () => {
        if (world.working(ref))
          return fail("Finish or stop the thread's current work before moving it.");
        let goal: { worktree: string | null; branch: string | null } = {
          worktree: null,
          branch: "main",
        };
        if (to.kind === "existing") goal = { worktree: to.path, branch: to.branch };
        if (to.kind === "worktree") {
          goal = {
            worktree: `${ROOT}/moved-${own.length + 1}`,
            branch: `t3/moved-${own.length + 1}`,
          };
          own = [
            ...own,
            { path: goal.worktree!, branch: goal.branch!, changed: false, unpushed: 0 },
          ];
        }
        return world.move(ref, goal) ? { ok: true as const } : fail("This thread was deleted.");
      }),
  };
}
