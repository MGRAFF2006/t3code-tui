/** The shared state of client-runtime, wired once for this client. */
import { createEnvironmentCatalogAtoms } from "@t3tools/client-runtime/state/connections";
import { createOrchestrationEnvironmentAtoms } from "@t3tools/client-runtime/state/orchestration";
import { createEnvironmentPresentationAtoms } from "@t3tools/client-runtime/state/presentation";
import { createEnvironmentProjectAtoms } from "@t3tools/client-runtime/state/projects";
import {
  createEnvironmentRpcCommand,
  provideAtomRuntime,
} from "@t3tools/client-runtime/state/runtime";
import { createServerEnvironmentAtoms } from "@t3tools/client-runtime/state/server";
import { createEnvironmentSessionAtoms } from "@t3tools/client-runtime/state/session";
import { createEnvironmentShellAtoms } from "@t3tools/client-runtime/state/shell";
import { createTerminalEnvironmentAtoms } from "@t3tools/client-runtime/state/terminal";
import {
  createEnvironmentThreadShellAtoms,
  createEnvironmentThreadStateAtoms,
  createThreadEnvironmentAtoms,
  createThreadFamilyAtoms,
} from "@t3tools/client-runtime/state/threads";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { ClientFolders } from "./files.ts";
import * as Platform from "./platform.ts";

export function createAtoms(folders: ClientFolders) {
  const runtime = Atom.runtime(Platform.layer(folders));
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
  return {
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
    projects: createEnvironmentProjectAtoms({
      serverConfigValueAtom: server.configValueAtom,
      catalogValueAtom: catalog.catalogValueAtom,
      snapshotAtom: commands.snapshotAtom,
    }),
    terminals: createTerminalEnvironmentAtoms(runtime),
    readRefs: createEnvironmentRpcCommand(runtime, {
      label: "tui:read-refs",
      tag: WS_METHODS.vcsListRefs,
    }),
    orchestration: createOrchestrationEnvironmentAtoms(runtime),
  };
}

export type Atoms = ReturnType<typeof createAtoms>;
