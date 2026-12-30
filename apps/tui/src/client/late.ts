/**
 * The parts of the client behind pages of their own. `live.ts` loads them all at once when the first of them is asked for,
 * so that the start does not read them.
 */
import { createClones } from "./areas/clone/live.ts";
import { createWorktrees } from "./areas/worktrees/live.ts";
import { createRepositories } from "./areas/repositories/live.ts";
import { createProviders } from "./areas/providers/live.ts";
import { createYear } from "./areas/year/live.ts";
import { createUsage } from "./areas/usage/live.ts";
import { createLinks } from "./areas/links/live.ts";
import { createAccess } from "./areas/access/live.ts";
import { createDevices } from "./areas/devices/live.ts";
import { createGuides } from "./areas/guide/live.ts";
import { createScripts } from "./areas/scripts/live.ts";
import { createTools } from "./areas/tools/live.ts";
import { createAgentSettings } from "./areas/agent-settings/live.ts";
import { createAcp } from "./areas/acp/live.ts";
import { createVoice } from "./areas/voice/live.ts";
import { createForges } from "./areas/forges/live.ts";
import { createTrackers } from "./areas/trackers/live.ts";
import { createPrices } from "./areas/prices/live.ts";
import { createServices } from "./areas/services/live.ts";
import { createEarlier } from "./areas/earlier/live.ts";
import { createDiagnostics } from "./areas/diagnostics/live.ts";
import { createGuests } from "./areas/guests/live.ts";
import { createPrompts } from "./areas/prompts/live.ts";
import { createLinked } from "./areas/linked/live.ts";
import { createPreviews } from "./areas/previews/live.ts";
import { createStorage } from "./areas/storage/live.ts";
import { createSchedule } from "./areas/schedule/live.ts";
import { createWorkflowDefinitions } from "./areas/workflows/definitions.ts";
import { createWorkflows } from "./areas/workflows/live.ts";
import { createDiffs } from "./areas/diffs/live.ts";
import { createFiles } from "./areas/files/live.ts";
import { createGit } from "./areas/git/live.ts";
import { createIssues } from "./areas/issues/live.ts";
import { createPullRequests } from "./areas/pulls/live.ts";
import type { ProjectArea } from "./areas/projects/types.ts";
import type { ThreadServices } from "./thread.ts";
import type { Overview, Signal } from "./types.ts";

export type LateParts = ReturnType<typeof createLate>;

export function createLate(
  services: ThreadServices,
  more: {
    readonly overview: Signal<Overview>;
    readonly addProject: ProjectArea["addProject"];
  },
) {
  return {
    ...createClones(services),
    ...createWorktrees(services),
    ...createRepositories(services),
    ...createProviders(services),
    ...createYear(services),
    ...createUsage(services, () =>
      more.overview.get().hosts.map(({ environmentId }) => environmentId),
    ),
    ...createLinks(services),
    ...createAccess(services),
    ...createDevices(services),
    ...createGuides(services),
    ...createScripts(services),
    ...createTools(services),
    ...createAgentSettings(services),
    ...createAcp(services),
    ...createVoice(services),
    ...createForges(services),
    ...createTrackers(services),
    ...createPrices(services),
    ...createServices(services),
    ...createEarlier(services, more.addProject),
    ...createDiagnostics(services),
    ...createGuests(services),
    ...createPrompts(services),
    ...createLinked(services),
    ...createPreviews(services),
    ...createStorage(services),
    ...createSchedule(services),
    ...createWorkflowDefinitions(services),
    ...createWorkflows(services),
    ...createDiffs(services),
    ...createFiles(services),
    ...createGit(services),
    ...createIssues(services),
    ...createPullRequests(services),
  };
}
