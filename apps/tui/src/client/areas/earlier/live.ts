// oxlint-disable effecttsgo/global-date -- the edge between atoms and the interface
import type { AgentSessionSource } from "@t3tools/contracts/agentSessions";
import { ask, type Asker } from "../../ask.ts";
import { failure } from "../../errors.ts";
import type { ProjectArea } from "../projects/types.ts";
import type { EarlierArea } from "./types.ts";

const NAMES: Readonly<Record<AgentSessionSource, string>> = {
  claudeAgent: "Claude",
  codex: "Codex",
  pi: "Pi",
};
const STILL_NEW_MS = 5 * 60_000;
const time = (at: string | null) => (at === null ? null : Date.parse(at));

export function createEarlier(services: Asker, addProject: ProjectArea["addProject"]): EarlierArea {
  const { atoms } = services;
  const scan: EarlierArea["earlierSessions"] = async (environmentId) => {
    const found = await ask(
      services,
      atoms.requests.scanSessions,
      environmentId,
      {},
      "The conversations of the agents could not be looked through.",
    );
    if (!found.ok) return found;
    const { candidates, truncated } = found.value;
    return {
      ok: true,
      cut: truncated === true,
      folders: candidates
        .filter(({ threadCount }) => threadCount > 0)
        .map((folder) => ({
          path: folder.path,
          title: folder.title,
          projectId: folder.projectId ?? null,
          agents: folder.sources.map((source) => NAMES[source]),
          conversations: folder.threadCount,
          lastAt: time(folder.lastActiveAt),
          done: folder.alreadyImported,
        }))
        .toSorted((left, right) => (right.lastAt ?? 0) - (left.lastAt ?? 0)),
    };
  };
  return {
    earlierSessions: scan,
    takeOverEarlier: async (environmentId, path) => {
      // Looked for again: the page can be old, and only folders T3 found itself are taken.
      const found = await scan(environmentId);
      if (!found.ok) return found;
      const folder = found.folders.find((candidate) => candidate.path === path);
      if (!folder) return failure("There are no conversations in this folder any more.");
      let { projectId } = folder;
      if (projectId === null) {
        const made = await addProject(environmentId, path);
        if (!made.ok) return made;
        ({ projectId } = made);
      }
      const taken = await ask(
        services,
        atoms.requests.importSessions,
        environmentId,
        { projectId, expectedWorkspaceRoot: path },
        "The conversations could not be taken over.",
      );
      return taken.ok
        ? {
            ok: true,
            projectId,
            taken: taken.value.importedCount,
            skipped: taken.value.skippedCount,
          }
        : taken;
    },
    refreshPrices: async (environmentId) => {
      const prices = await ask(
        services,
        atoms.server.refreshUsageRates,
        environmentId,
        {},
        "The prices could not be fetched.",
      );
      if (!prices.ok) return prices;
      const { status, fetchedAt, knownModels } = prices.value;
      if (status === "unavailable")
        return failure("The prices could not be fetched, and T3 has none. Costs stay unknown.");
      const at = time(fetchedAt);
      // T3 asks its source again after a minute at the earliest. Older ones after all that mean that it got no answer.
      return status === "cached" && (at === null || Date.now() - at > STILL_NEW_MS)
        ? failure("The newest prices could not be fetched. T3 goes on with those it has.")
        : { ok: true, models: knownModels, fetchedAt: at };
    },
  };
}
