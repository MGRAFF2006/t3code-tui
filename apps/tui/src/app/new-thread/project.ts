/** Which project a new thread belongs to when nobody said so. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Workspace } from "../../client/areas/projects/types.ts";
import type { Project, ThreadRow } from "../../client/types.ts";
import type { App } from "../types.ts";

const inside = (folder: string, path: string) =>
  folder === path || folder.startsWith(path.endsWith("/") ? path : `${path}/`);

export const projectOf = (app: App, row: ThreadRow | null): Project | null =>
  app
    .overview()
    .projects.find(
      (project) => project.environmentId === row?.ref.environmentId && project.id === row.projectId,
    ) ?? null;

/** The person chose it by where they stand. */
export const FROM_FOLDER = "the folder you started in";

export function startingProject(
  app: App,
  folder: string | null,
  /** Where something is written and not sent yet. */
  begun: Project | null,
  /** They come back to that from where they left it. */
  isReturning = false,
): {
  readonly project: Project;
  readonly why: string;
  /** Set when somebody stands in a worktree. */
  readonly workspace?: Workspace | null;
} | null {
  if (begun && isReturning) return { project: begun, why: "where you began this" };
  const { projects, threads } = app.overview();
  const own = projects.filter((project) => !project.scratch && !project.archived);
  const ofThread = (row = app.target()) => projectOf(app, row);
  const open = app.openKey() === null ? null : ofThread();
  if (open) return { project: open, why: "from the open thread" };
  if (begun) return { project: begun, why: "where you began this" };
  const here =
    folder === null
      ? undefined
      : own
          .filter((project) => inside(folder, project.path))
          .toSorted((a, b) => b.path.length - a.path.length)[0];
  if (here) return { project: here, why: FROM_FOLDER };
  const standsIn =
    folder === null
      ? undefined
      : threads.find(({ worktree }) => worktree !== null && inside(folder, worktree));
  const ofWorktree = standsIn && projectOf(app, standsIn);
  if (standsIn?.worktree && ofWorktree)
    return {
      project: ofWorktree,
      why: "the worktree you started in",
      workspace: { kind: "existing", path: standsIn.worktree, branch: standsIn.branch },
    };
  const marked = ofThread();
  if (marked) return { project: marked, why: "from the marked thread" };
  const last = threads[0] && ofThread(threads[0]);
  if (last) return { project: last, why: "used last" };
  return own[0] ? { project: own[0], why: own[0].path } : null;
}

/** The folder T3 keeps for threads without a project. null after a failure, which was said. */
export async function scratchProject(
  app: App,
  environmentId: EnvironmentId,
): Promise<Project | null> {
  const made = await app.busy("Preparing", app.client.scratch(environmentId));
  if (!made.ok) {
    app.fail(made.message);
    return null;
  }
  return (
    app
      .overview()
      .projects.find(
        (each) => each.id === made.projectId && each.environmentId === environmentId,
      ) ?? {
      environmentId,
      id: made.projectId,
      title: "No project",
      path: "",
      scratch: true,
      pinned: false,
      archived: false,
      threads: 0,
      repository: false,
    }
  );
}
