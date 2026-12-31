/** The shared state of client-runtime, wired once for this client. */
import { createProviderWorkspaceSnapshotRefreshAtomFamily } from "@t3tools/client-runtime/providerSkills";
import { createEnvironmentCatalogAtoms } from "@t3tools/client-runtime/state/connections";
import { createIssueTrackerEnvironmentAtoms } from "@t3tools/client-runtime/state/issue-trackers";
import { createIssueEnvironmentAtoms } from "@t3tools/client-runtime/state/issues";
import {
  createPullRequestEnvironmentAtoms,
  createPullRequestStackAtomFamily,
} from "@t3tools/client-runtime/state/pull-requests";
import { createOrchestrationEnvironmentAtoms } from "@t3tools/client-runtime/state/orchestration";
import { createEnvironmentPresentationAtoms } from "@t3tools/client-runtime/state/presentation";
import {
  createEnvironmentProjectAtoms,
  createProjectEnvironmentAtoms,
} from "@t3tools/client-runtime/state/projects";
import {
  createEnvironmentRpcCommand,
  provideAtomRuntime,
} from "@t3tools/client-runtime/state/runtime";
import { createServerEnvironmentAtoms } from "@t3tools/client-runtime/state/server";
import { createEnvironmentSessionAtoms } from "@t3tools/client-runtime/state/session";
import { createEnvironmentShellAtoms } from "@t3tools/client-runtime/state/shell";
import { createTerminalEnvironmentAtoms } from "@t3tools/client-runtime/state/terminal";
import { createSourceControlEnvironmentAtoms } from "@t3tools/client-runtime/state/source-control";
import {
  createVcsActionManager,
  createVcsEnvironmentAtoms,
} from "@t3tools/client-runtime/state/vcs";
import {
  createEnvironmentThreadShellAtoms,
  createEnvironmentThreadStateAtoms,
  createOlderSettledThreadAtoms,
  createThreadEnvironmentAtoms,
  createThreadFamilyAtoms,
} from "@t3tools/client-runtime/state/threads";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { createRenewed } from "./areas/known/seen.ts";
import { isReplacement, outlived, placesOf } from "./replaced.ts";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { SshQuestions } from "./areas/machines/ssh.ts";
import type { Attention } from "./attention.ts";
import type { ClientFolders } from "./files.ts";
import * as Platform from "./platform.ts";
import { createRequests } from "./requests.ts";

export function createAtoms(folders: ClientFolders, ssh: SshQuestions, attention: Attention) {
  const runtime = Atom.runtime(Platform.layer(folders, ssh, attention));
  const catalog = createEnvironmentCatalogAtoms(runtime);
  const session = createEnvironmentSessionAtoms(runtime);
  const server = createServerEnvironmentAtoms(runtime, {
    initialConfigValueAtom: session.initialConfigValueAtom,
    omitRefreshedProviders: true,
  });
  const presentations = createEnvironmentPresentationAtoms({
    catalogValueAtom: catalog.catalogValueAtom,
    stateAtom: catalog.stateAtom,
    serverConfigValueAtom: server.configValueAtom,
  });
  const shells = createEnvironmentShellAtoms(runtime);
  const families = createThreadFamilyAtoms(runtime, shells.stateAtom);
  const commands = createThreadEnvironmentAtoms(
    runtime,
    families.snapshotAtom,
    shells.commandHistoryAtom,
  );
  const projects = createEnvironmentProjectAtoms({
    serverConfigValueAtom: server.configValueAtom,
    catalogValueAtom: catalog.catalogValueAtom,
    snapshotAtom: commands.snapshotAtom,
  });
  const pullRequests = createPullRequestEnvironmentAtoms(runtime);
  let known: ReadonlySet<EnvironmentId> = new Set();
  const renewed = createRenewed(folders.state);
  /** Machines that were set up anew and are in the list a second time, as they are now. */
  const outlivedAtom = Atom.make((get) => {
    const { entries } = get(catalog.catalogValueAtom);
    const next = outlived(
      [...entries].flatMap(([environmentId, entry]) => {
        if (!entry.enabled) return [];
        const state = AsyncResult.getOrElse(get(catalog.stateAtom(environmentId)), () => null);
        return [
          {
            environmentId,
            label: entry.target.label,
            addresses: placesOf(entry),
            connected: state?.phase === "connected",
            replaced: isReplacement(state?.lastFailure),
          },
        ];
      }),
      get(renewed.atom),
    );
    if (next.size !== known.size || [...next].some((id) => !known.has(id))) known = next;
    return known;
  });
  return {
    outlivedAtom,
    renewed,
    runtime,
    /** Runs an effect with the services of this client. */
    run: <A, E>(
      registry: AtomRegistry.AtomRegistry,
      effect: Effect.Effect<A, E, Layer.Success<ReturnType<typeof Platform.layer>>>,
    ): Promise<A> => Effect.runPromise(provideAtomRuntime(registry, runtime)(effect)),
    catalog,
    session,
    server,
    presentations,
    shells,
    /** The state itself changes with every step of every agent. A list that read it would be made anew each time. */
    shellStatusAtom: Atom.family((environmentId: EnvironmentId) =>
      Atom.make((get) => get(shells.stateValueAtom(environmentId)).status),
    ),
    families,
    commands,
    threads: createEnvironmentThreadStateAtoms(runtime),
    threadShells: createEnvironmentThreadShellAtoms({
      catalogValueAtom: catalog.catalogValueAtom,
      connectionPhaseAtom: presentations.connectionPhaseAtom,
      snapshotAtom: commands.snapshotAtom,
      shellStateAtom: shells.stateValueAtom,
      threadFamilyAtom: families.familyAtom,
      hiddenThreadTagsAtom: server.hiddenThreadTagsAtom,
      threadGroupsEnabledAtom: server.threadGroupsEnabledAtom,
    }),
    projects,
    projectCommands: createProjectEnvironmentAtoms(runtime, { projectAtom: projects.projectAtom }),
    terminals: createTerminalEnvironmentAtoms(runtime),
    olderSettled: createOlderSettledThreadAtoms(runtime, shells.stateAtom),
    vcs: createVcsEnvironmentAtoms(runtime),
    vcsActions: createVcsActionManager(runtime),
    sourceControl: createSourceControlEnvironmentAtoms(runtime),
    pullRequests,
    pullRequestStack: createPullRequestStackAtomFamily(runtime, pullRequests.refreshes),
    issues: createIssueEnvironmentAtoms(runtime),
    issueTrackers: createIssueTrackerEnvironmentAtoms(runtime),
    requests: createRequests(runtime),
    readRefs: createEnvironmentRpcCommand(runtime, {
      label: "tui:read-refs",
      tag: WS_METHODS.vcsListRefs,
    }),
    searchEntries: createEnvironmentRpcCommand(runtime, {
      label: "tui:search-entries",
      tag: WS_METHODS.projectsSearchEntries,
    }),
    createAssetUrl: createEnvironmentRpcCommand(runtime, {
      label: "tui:create-asset-url",
      tag: WS_METHODS.assetsCreateUrl,
    }),
    skillRefresh: createProviderWorkspaceSnapshotRefreshAtomFamily({
      providers: server.providersValueAtom,
      refreshProviders: server.refreshProviders,
    }),
    diffPreview: createEnvironmentRpcCommand(runtime, {
      label: "tui:diff-preview",
      tag: WS_METHODS.reviewGetDiffPreview,
    }),
    branchCommits: createEnvironmentRpcCommand(runtime, {
      label: "tui:branch-commits",
      tag: WS_METHODS.reviewGetBranchCommits,
    }),
    turnDiff: createEnvironmentRpcCommand(runtime, {
      label: "tui:turn-diff",
      tag: ORCHESTRATION_V2_WS_METHODS.getTurnDiff,
    }),
    threadDiff: createEnvironmentRpcCommand(runtime, {
      label: "tui:thread-diff",
      tag: ORCHESTRATION_V2_WS_METHODS.getFullThreadDiff,
    }),
    orchestration: createOrchestrationEnvironmentAtoms(runtime, {
      shellState: shells.stateValueAtom,
    }),
    /** For the commands of T3 that `commands` has no name for. */
    dispatch: createEnvironmentRpcCommand(runtime, {
      label: "tui:dispatch",
      tag: ORCHESTRATION_V2_WS_METHODS.dispatchCommand,
    }),
  };
}

export type Atoms = ReturnType<typeof createAtoms>;
