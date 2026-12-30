/** The worktrees of a project, and threads that change where they work. */
// oxlint-disable effecttsgo/crypto-random-uuid -- the edge between atoms and the interface
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { VcsRef } from "@t3tools/contracts/git";
import { buildTemporaryWorktreeBranchName } from "@t3tools/shared/git";
import { act, ask, type Asker } from "../../ask.ts";
import { done, failure } from "../../errors.ts";
import { folderOf, NO_FOLDER } from "../../place.ts";
import type { Failure } from "../../types.ts";
import type { Worktree, WorktreeArea } from "./types.ts";

const PAGE = 200;
const PAGES = 20;
const AT_ONCE = 4;
const GONE = "This project is not on that machine any more.";
const count = (number: number, one: string) => `${number} ${one}${number === 1 ? "" : "s"}`;

export function createWorktrees(services: Asker): WorktreeArea {
  const { atoms, registry } = services;
  const rootOf = (environmentId: EnvironmentId, projectId: ProjectId) =>
    registry.get(atoms.projects.projectAtom({ environmentId, projectId }))?.workspaceRoot ?? null;
  const threadsIn = (environmentId: EnvironmentId, path: string) =>
    registry
      .get(atoms.threadShells.navigationThreadShellsAtom)
      .filter((thread) => thread.environmentId === environmentId && thread.worktreePath === path)
      .length;

  const refsOf = async (
    environmentId: EnvironmentId,
    cwd: string,
  ): Promise<{ readonly ok: true; readonly refs: ReadonlyArray<VcsRef> } | Failure> => {
    const refs: Array<VcsRef> = [];
    let cursor: number | null = null;
    for (let page = 0; page < PAGES; page += 1) {
      const read: Awaited<ReturnType<typeof readPage>> = await readPage(environmentId, cwd, cursor);
      if (!read.ok) return read;
      refs.push(...read.value.refs);
      cursor = read.value.nextCursor;
      if (cursor === null) break;
    }
    return { ok: true, refs };
  };
  const readPage = (environmentId: EnvironmentId, cwd: string, cursor: number | null) =>
    ask(
      services,
      atoms.readRefs,
      environmentId,
      {
        cwd,
        limit: PAGE,
        refKind: "local" as const,
        // Someone may have made or removed one outside of T3.
        ...(cursor === null ? { refresh: true } : { cursor }),
      },
      "The worktrees could not be read.",
    );

  const examine = async (
    environmentId: EnvironmentId,
    { name, worktreePath }: VcsRef,
  ): Promise<Worktree> => {
    const path = worktreePath!;
    const threads = threadsIn(environmentId, path);
    const read = await ask(services, atoms.vcs.refreshStatus, environmentId, { cwd: path }, "");
    const status = read.ok && !("omitted" in read.value) ? read.value : null;
    const unpushed =
      status === null
        ? 0
        : status.hasUpstream
          ? status.aheadCount
          : (status.aheadOfDefaultCount ?? 0);
    const reasons = [
      status?.hasWorkingTreeChanges === true ? "changes that are not committed" : null,
      unpushed > 0
        ? `${count(unpushed, "commit")} that ${unpushed === 1 ? "is" : "are"} not pushed`
        : null,
      threads > 0 ? `${count(threads, "thread")} in it` : null,
    ].filter((reason) => reason !== null);
    return {
      path,
      branch: name,
      threads,
      changed: status?.hasWorkingTreeChanges ?? null,
      keptBecause: reasons.length === 0 ? null : `It has ${reasons.join(", ")}.`,
    };
  };

  return {
    worktrees: async (environmentId, projectId) => {
      const cwd = rootOf(environmentId, projectId);
      if (cwd === null) return failure(GONE);
      const read = await refsOf(environmentId, cwd);
      if (!read.ok) return read;
      const waiting = read.refs.filter(
        ({ worktreePath }) => worktreePath !== null && worktreePath !== cwd,
      );
      const worktrees: Array<Worktree> = [];
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          for (let next = waiting.shift(); next; next = waiting.shift())
            worktrees.push(await examine(environmentId, next));
        }),
      );
      return {
        ok: true,
        worktrees: worktrees.toSorted(
          (left, right) =>
            Number(left.keptBecause !== null) - Number(right.keptBecause !== null) ||
            left.branch.localeCompare(right.branch),
        ),
      };
    },
    removeWorktree: async (environmentId, projectId, path, { force = false } = {}) => {
      const cwd = rootOf(environmentId, projectId);
      if (cwd === null) return failure(GONE);
      if (!force) {
        const read = await refsOf(environmentId, cwd);
        if (!read.ok) return read;
        const ref = read.refs.find(({ worktreePath }) => worktreePath === path);
        if (!ref) return failure("This worktree is not there any more.");
        const { keptBecause } = await examine(environmentId, ref);
        if (keptBecause !== null) return failure(keptBecause);
      }
      return act(
        services,
        atoms.vcs.removeWorktree,
        environmentId,
        { cwd, path, force },
        "Git could not remove this worktree.",
      );
    },
    moveThread: async (ref, to) => {
      const { environmentId, threadId } = ref;
      const folder = folderOf(services, ref);
      if (folder === null) return failure(NO_FOLDER);
      const { projectId, projectRoot: cwd } = folder;
      let path: string | null = null;
      let branch: string | null = null;
      if (to.kind === "existing") ({ path, branch } = to);
      else if (to.kind === "worktree") {
        const refs = await refsOf(environmentId, cwd);
        if (!refs.ok) return refs;
        // As in the other clients: the default branch, else the one the project is on.
        const base =
          to.base ??
          refs.refs.find(({ isDefault }) => isDefault)?.name ??
          refs.refs.find(({ current }) => current)?.name;
        if (base === undefined) return failure("Choose a branch to start from.");
        const made = await ask(
          services,
          atoms.vcs.createWorktree,
          environmentId,
          {
            cwd,
            refName: base,
            newRefName: buildTemporaryWorktreeBranchName((bytes) =>
              crypto
                .randomUUID()
                .replaceAll("-", "")
                .slice(0, bytes * 2),
            ),
            path: null,
            ...(to.fromOrigin === null ? {} : { startFromOrigin: to.fromOrigin }),
          },
          "The worktree could not be made.",
        );
        if (!made.ok) return made;
        path = made.value.worktree.path;
        branch = made.value.worktree.refName;
      }
      const moved = await act(
        services,
        atoms.projectCommands.moveThreadWorkspace,
        environmentId,
        {
          threadId,
          target:
            path === null
              ? { type: "project" as const, projectId }
              : { type: "directory" as const, path },
        },
        "The thread could not be moved.",
      );
      if (!moved.ok) {
        // A worktree made only for this move helps nobody now.
        if (to.kind === "worktree" && path !== null)
          await act(
            services,
            atoms.vcs.removeWorktree,
            environmentId,
            { cwd, path, force: true },
            "",
          );
        return moved;
      }
      if (path === null) {
        const status = await ask(services, atoms.vcs.refreshStatus, environmentId, { cwd }, "");
        branch = status.ok && !("omitted" in status.value) ? status.value.refName : null;
      }
      if (branch === null) return done;
      return act(
        services,
        atoms.commands.updateMetadata,
        environmentId,
        { threadId, branch },
        "The thread moved, but T3 could not note its branch.",
      );
    },
  };
}
