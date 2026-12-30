/** The order of the projects, which every app of T3 keeps for itself. Pinned ones always come first. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { readText, writeText } from "./files.ts";
import type { Project } from "./types.ts";

const keyOf = (environmentId: EnvironmentId, id: ProjectId) => `${environmentId}:${id}`;

export function createProjectOrder(file: string) {
  let saved: ReadonlyArray<string> = [];
  try {
    const read: unknown = JSON.parse(readText(file) ?? "[]");
    if (Array.isArray(read)) saved = read.map(String);
  } catch {
    // Without it they stand in T3's order.
  }
  const sorted = (projects: ReadonlyArray<Project>): ReadonlyArray<Project> => {
    const places = new Map(saved.map((key, index) => [key, index]));
    const place = (project: Project) =>
      places.get(keyOf(project.environmentId, project.id)) ?? saved.length;
    return projects.toSorted(
      (left, right) => Number(right.pinned) - Number(left.pinned) || place(left) - place(right),
    );
  };
  return {
    sorted,
    /** `projects` is what is listed now. */
    move: (
      projects: ReadonlyArray<Project>,
      environmentId: EnvironmentId,
      id: ProjectId,
      before: ProjectId | null,
    ) => {
      const key = keyOf(environmentId, id);
      const others = projects
        .map((project) => keyOf(project.environmentId, project.id))
        .filter((candidate) => candidate !== key);
      const at = before === null ? -1 : others.indexOf(keyOf(environmentId, before));
      const listed = at < 0 ? [...others, key] : others.toSpliced(at, 0, key);
      // Machines that are away keep their projects' places behind the ones that are here.
      saved = [...listed, ...saved.filter((candidate) => !listed.includes(candidate))];
      writeText(file, JSON.stringify(saved));
    },
  };
}
