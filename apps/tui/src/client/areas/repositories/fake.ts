import { fail, type Simulation } from "../../fake-simulate.ts";
import type { LayoutCommand, Repository, RepositoryArea } from "./types.ts";

const repository = (name: string, path: string, found = false): Repository => ({
  name,
  path,
  folder: path,
  state: "repository",
  found,
});

/** The club site works in three repositories; everything else in one. */
export function fakeRepositories(
  simulation: Simulation,
  projectOf: (threadId: string) => string | null,
): RepositoryArea {
  const own = new Map<string, ReadonlyArray<Repository>>([
    [
      "judo-club-site",
      [
        repository("content", "/home/mathis/Projects/judo-club-site/content", true),
        repository("design", "/home/mathis/Projects/judo-design"),
      ],
    ],
  ]);
  let commands: ReadonlyArray<LayoutCommand> = [
    { kind: "create", command: "./scripts/layout.sh create", approved: false },
  ];
  return {
    repositories: (place) =>
      simulation.act("repositories", place.environmentId, () => {
        const id = "threadId" in place ? projectOf(place.threadId) : place.projectId;
        return { ok: true as const, repositories: own.get(id ?? "") ?? [] };
      }),
    addRepository: (environmentId, projectId, path) =>
      simulation.act("addRepository", environmentId, () => {
        const name = path.trim().split("/").findLast(Boolean);
        if (!name) return fail("Enter the path of a folder.");
        own.set(projectId, [...(own.get(projectId) ?? []), repository(name, path.trim())]);
        return { ok: true as const };
      }),
    removeRepository: (environmentId, projectId, path) =>
      simulation.act("removeRepository", environmentId, () => {
        const listed = own.get(projectId) ?? [];
        const known = listed.find((candidate) => candidate.path === path);
        if (!known) return fail("This folder does not belong to the project any more.");
        if (known.found)
          return fail("T3 finds this repository inside the project, so it cannot be taken out.");
        own.set(
          projectId,
          listed.filter((candidate) => candidate !== known),
        );
        return { ok: true as const };
      }),
    layoutCommands: (environmentId, projectId) =>
      simulation.act("layoutCommands", environmentId, () => ({
        ok: true as const,
        commands: projectId === "judo-club-site" ? commands : [],
      })),
    approveLayoutCommands: (environmentId, _projectId, approved) =>
      simulation.act("approveLayoutCommands", environmentId, () => {
        commands = commands.map((known) => ({
          ...known,
          approved:
            known.approved ||
            approved.some(({ kind, command }) => kind === known.kind && command === known.command),
        }));
        return { ok: true as const };
      }),
  };
}
