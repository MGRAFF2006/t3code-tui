import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import type { EarlierArea, EarlierFolder } from "./types.ts";

const HOUR = 3_600_000;

/** Conversations in a folder T3 knows, in one it does not know, and in one that is done. */
export function fakeEarlier(simulation: Simulation, now: number): EarlierArea {
  const start: ReadonlyArray<EarlierFolder> = [
    {
      path: "/home/mathis/Projects/scoreboard",
      title: "scoreboard",
      projectId: ProjectId.make("scoreboard"),
      agents: ["Claude", "Codex"],
      conversations: 14,
      lastAt: now - 5 * HOUR,
      done: false,
    },
    {
      path: "/home/mathis/Projects/lab-protocols",
      title: "lab-protocols",
      projectId: null,
      agents: ["Claude"],
      conversations: 3,
      lastAt: now - 70 * HOUR,
      done: false,
    },
    {
      path: "/home/mathis/Projects/judo-club-site",
      title: "judo-club-site",
      projectId: ProjectId.make("judo-club-site"),
      agents: ["Codex"],
      conversations: 6,
      lastAt: now - 400 * HOUR,
      done: true,
    },
  ];
  const machines = new Map<string, ReadonlyArray<EarlierFolder>>();
  return {
    earlierSessions: (environmentId) =>
      simulation.act("earlier.scan", environmentId, () => ({
        ok: true as const,
        folders: machines.get(environmentId) ?? start,
        cut: false,
      })),
    takeOverEarlier: (environmentId, path) =>
      simulation.act("earlier.take", environmentId, () => {
        const folders = machines.get(environmentId) ?? start;
        const folder = folders.find((candidate) => candidate.path === path);
        if (!folder) return fail("There are no conversations in this folder any more.");
        const projectId = folder.projectId ?? ProjectId.make(folder.title);
        machines.set(
          environmentId,
          folders.map((other) => (other === folder ? { ...folder, projectId, done: true } : other)),
        );
        return {
          ok: true as const,
          projectId,
          taken: folder.done ? 0 : folder.conversations - 1,
          skipped: folder.done ? folder.conversations : 1,
        };
      }),
    refreshPrices: (environmentId) =>
      simulation.act("earlier.prices", environmentId, () => ({
        ok: true as const,
        models: 412,
        fetchedAt: now,
      })),
  };
}
