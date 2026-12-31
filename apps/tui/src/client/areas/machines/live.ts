/** Every saved machine, with the ways to reach it and the T3 Code that runs there. */
import {
  canEditRouteAddress,
  type ConnectionCatalogEntry,
  connectionDiagnosisText,
  ConnectionOnboarding,
  connectionRouteAddress,
  connectionRouteId,
  connectionRouteLabelText,
  connectionRoutes,
  environmentMcpUrl,
  type EnvironmentPresentation,
  isLearned,
  presentConnectionDiagnosis,
  pullRequestRoutingConnectionKey,
  pullRequestRoutingPermissionFor,
} from "@t3tools/client-runtime/connection";
import { createCloudLinkStateAtom } from "@t3tools/client-runtime/cloud-link";
import {
  createOutdatedServerDescriptionCommand,
  createOutdatedServerUpdateCommand,
} from "@t3tools/client-runtime/state/outdatedServerUpdate";
import { createRuntimeCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { refusedUpdateReason, type ServerUpdateState } from "@t3tools/client-runtime/state/server";
import { serverUpdateSkipReason, updatableMachine } from "@t3tools/client-runtime/update-servers";
import { AuthEnvironmentMaintainScope, sessionGrantsScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ExecutionEnvironmentPlatform } from "@t3tools/contracts/environment";
import { type CliReleaseChannel, cliReleaseChannelOf } from "@t3tools/shared/cliRelease";
import { compareSemverVersions } from "@t3tools/shared/semver";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type { Asker } from "../../ask.ts";
import { commandResult, done, failure, hostProblem } from "../../errors.ts";
import { isReplacement } from "../../replaced.ts";
import { PHASES } from "../../rows.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Result } from "../../types.ts";
import { createWhoIs } from "../../who.ts";
import { newestRelease } from "./releases.ts";
import type { SshQuestions } from "./ssh.ts";
import { createTracks, trackOf } from "./track.ts";
import type { Machine, MachineList, MachinesArea, MachinesState, MachineUpdate } from "./types.ts";

const QUIET = { reportFailure: false } as const;
const GONE = "This machine is not saved here any more.";
const SYSTEMS = { darwin: "macOS", linux: "Linux", windows: "Windows", unknown: null } as const;
const STAGES = {
  downloading: "Downloading…",
  installing: "Downloading…",
  resuming: "Restarting…",
} as const;

const systemOf = ({ os, arch }: ExecutionEnvironmentPlatform) => {
  const name = SYSTEMS[os];
  return name === null ? null : arch === "other" ? name : `${name} ${arch}`;
};

export function createMachineList(
  services: Asker,
  questions: SshQuestions,
  connectSsh: MachinesArea["addSsh"],
): MachinesArea {
  const { atoms, registry, hostLabel } = services;
  const onboarding = ConnectionOnboarding.ConnectionOnboarding;
  const pair = createRuntimeCommand(atoms.runtime, {
    label: "tui:add-route",
    execute: (input: ConnectionOnboarding.PairingConnectionInput) =>
      onboarding.pipe(Effect.flatMap((service) => service.registerPairing(input))),
  });
  const moveAddress = createRuntimeCommand(atoms.runtime, {
    label: "tui:change-address",
    execute: (input: ConnectionOnboarding.BearerConnectionUpdateInput) =>
      onboarding.pipe(Effect.flatMap((service) => service.updateBearer(input))),
  });
  const whoIs = createWhoIs(services);
  const describeOutdated = createOutdatedServerDescriptionCommand(atoms.runtime);
  const updateOutdated = createOutdatedServerUpdateCommand(atoms.runtime);
  const cloudLink = createCloudLinkStateAtom(atoms.runtime);

  const newest = new Map<CliReleaseChannel, string | null>();
  /** Versions of machines too old to connect to, which never send their configuration. */
  const outdated = new Map<EnvironmentId, string>();
  const lookedAt = Atom.make(0).pipe(Atom.keepAlive);
  const looking = Atom.make(false).pipe(Atom.keepAlive);

  const targetFor = (version: string | null): string | null => {
    if (version === null) return null;
    const latest = newest.get(cliReleaseChannelOf(version)) ?? null;
    return latest !== null && compareSemverVersions(latest, version) > 0 ? latest : null;
  };

  const updateOf = (
    presentation: EnvironmentPresentation,
    version: string | null,
    canMaintain: boolean,
    state: ServerUpdateState,
  ): MachineUpdate => {
    const latest = targetFor(version);
    const tooOld = presentation.connection.phase === "unsupported";
    return {
      latest,
      blocked:
        latest === null || tooOld || state.status === "running"
          ? null
          : (serverUpdateSkipReason(
              updatableMachine(presentation, { canMaintain, updateState: state }),
              latest,
            ) ?? refusedUpdateReason(presentation.serverConfig, latest)),
      running: state.status === "running" ? STAGES[state.stage] : null,
      problem: state.status === "failed" ? state.message : null,
    };
  };

  const diagnosisOf = (
    get: Atom.AtomContext,
    environmentId: EnvironmentId,
    label: string,
    serverVersion: string | null,
  ): Machine["diagnosis"] => {
    const state = AsyncResult.getOrElse(get(atoms.catalog.stateAtom(environmentId)), () => null);
    if (state === null || state.phase === "connected") return null;
    // T3 would send people to look whether it runs.
    const isReplaced = isReplacement(state.lastFailure);
    const diagnosis = presentConnectionDiagnosis({
      hostLabel: label,
      state,
      via: "direct",
      serverVersion,
    });
    return diagnosis === null || diagnosis.steps.length === 0
      ? null
      : {
          headline: isReplaced ? "Another T3 Code answers at its address" : diagnosis.headline,
          steps: isReplaced
            ? [
                `${label} was set up anew, or another machine has its address now. The access from before is worth nothing there.`,
                "Connect it again: `a` in the list of threads.",
                "This entry can go after that. What it shows is what was known before.",
              ]
            : diagnosis.steps,
          report: connectionDiagnosisText(label, diagnosis),
        };
  };

  const sharingOf = (
    get: { <A>(atom: Atom.Atom<A>): A },
    entry: ConnectionCatalogEntry,
  ): Machine["pullRequests"] => {
    if (get(atoms.catalog.catalogValueAtom).entries.size < 2) return null;
    const allowed = pullRequestRoutingPermissionFor(
      entry,
      get(atoms.catalog.pullRequestRoutingPermissionsValueAtom),
    );
    return {
      allowed: allowed === "read-write" ? "act" : allowed,
      // The trust belongs to an address, so that nobody can take the machine's place.
      why:
        pullRequestRoutingConnectionKey(entry) === null
          ? "This machine has no saved address to trust."
          : null,
    };
  };

  const machineAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get): Machine | null => {
      get(lookedAt);
      const presentation = get(atoms.presentations.presentationAtom(environmentId));
      if (presentation === null) return null;
      const { entry, connection, serverConfig, refusedRouteIds } = presentation;
      const connected = entry.enabled && connection.phase === "connected";
      const active = connected
        ? get(atoms.session.preparedConnectionValueAtom(environmentId))
        : null;
      const activeId =
        active !== null && active._tag === "Some" ? connectionRouteId(active.value.target) : null;
      const session = connected
        ? AsyncResult.getOrElse(get(atoms.session.sessionStateAtom(environmentId)), () => null)
        : null;
      const link = connected
        ? AsyncResult.getOrElse(get(cloudLink(environmentId)), () => null)
        : null;
      const linked = link !== null && link.linked && link.linkRevoked !== true;
      const version =
        serverConfig?.environment.serverVersion ?? outdated.get(environmentId) ?? null;
      return {
        environmentId,
        label: entry.target.label,
        on: entry.enabled,
        phase: entry.enabled ? PHASES[connection.phase] : "off",
        outlived: get(atoms.outlivedAtom).has(environmentId),
        problem: entry.enabled
          ? hostProblem(
              entry.target.label,
              connection,
              AsyncResult.getOrElse(get(atoms.catalog.stateAtom(environmentId)), () => null)
                ?.lastFailure?.failureCause,
            )
          : null,
        diagnosis: diagnosisOf(get, environmentId, entry.target.label, version),
        mcpUrl: environmentMcpUrl({
          entry,
          connectedTarget: active !== null && active._tag === "Some" ? active.value.target : null,
        }),
        pullRequests: sharingOf(get, entry),
        icon:
          serverConfig === null
            ? null
            : {
                chosen: serverConfig.settings.environmentIcon,
                own: serverConfig.environment.platform.machine ?? "server",
              },
        system: serverConfig === null ? null : systemOf(serverConfig.environment.platform),
        version,
        track: version === null ? null : trackOf(version),
        routes: connectionRoutes(entry).map((route) => {
          const id = connectionRouteId(route.target);
          return {
            id,
            name: connectionRouteLabelText(route),
            address: connectionRouteAddress(route),
            active: id === activeId,
            refused: refusedRouteIds.includes(id),
            found: isLearned(route),
            editable: canEditRouteAddress(entry, id),
          };
        }),
        update: updateOf(
          presentation,
          version,
          session !== null && sessionGrantsScope(session, AuthEnvironmentMaintainScope),
          get(atoms.server.updateStateAtom(environmentId)),
        ),
        connect:
          link === null
            ? null
            : {
                linked,
                reachable:
                  linked && link.reachability ? link.reachability.status === "reachable" : null,
                problem:
                  linked && link.reachability?.status === "unreachable"
                    ? `${link.reachability.reason} ${link.reachability.fix}`.trim()
                    : null,
                command: linked ? "t3 connect unlink" : "t3 connect link",
                publishing: linked
                  ? {
                      on: link.publishAgentActivity,
                      command: `t3 connect publish${link.publishAgentActivity ? " --disable" : ""}`,
                    }
                  : null,
              },
      };
    }),
  );

  const listAtom = Atom.make((get): MachinesState => {
    const { isReady, entries } = get(atoms.catalog.catalogValueAtom);
    return {
      loading: !isReady,
      lookingForUpdates: get(looking),
      machines: [...entries.keys()].flatMap((environmentId) => {
        const machine = get(machineAtom(environmentId));
        return machine === null ? [] : [machine];
      }),
    };
  });

  const finish = async (
    environmentId: EnvironmentId,
    result: Promise<Parameters<typeof commandResult>[0]>,
    fallback: string,
  ): Promise<Result> => commandResult(await result, hostLabel(environmentId), fallback);
  const find = (environmentId: EnvironmentId) => registry.get(machineAtom(environmentId));

  const tracks = createTracks(services, (environmentId) => {
    const presentation = registry.get(atoms.presentations.presentationAtom(environmentId));
    if (!presentation) return null;
    const session = AsyncResult.getOrElse(
      registry.get(atoms.session.sessionStateAtom(environmentId)),
      () => null,
    );
    return updatableMachine(presentation, {
      canMaintain: session !== null && sessionGrantsScope(session, AuthEnvironmentMaintainScope),
      updateState: registry.get(atoms.server.updateStateAtom(environmentId)),
    });
  });

  const lookForUpdates = async (): Promise<Result> => {
    if (registry.get(looking)) return done;
    registry.set(looking, true);
    try {
      const machines = registry.get(listAtom).machines;
      for (const { environmentId, phase, version } of machines) {
        if (version !== null || phase !== "blocked") continue;
        const described = await runAtomCommand(registry, describeOutdated, environmentId, QUIET);
        if (described._tag === "Success")
          outdated.set(environmentId, described.value.serverVersion);
      }
      registry.update(lookedAt, (count) => count + 1);
      const channels = new Set(
        registry
          .get(listAtom)
          .machines.flatMap(({ version }) =>
            version === null ? [] : [cliReleaseChannelOf(version)],
          ),
      );
      for (const channel of channels) newest.set(channel, await newestRelease(channel));
      return done;
    } catch (error) {
      return failure(
        error instanceof Error && error.message.startsWith("GitHub")
          ? error.message
          : "GitHub could not be asked for the newest T3 Code. Check the network.",
      );
    } finally {
      registry.update(lookedAt, (count) => count + 1);
      registry.set(looking, false);
    }
  };

  return {
    machines: (): MachineList => {
      const state = createSignal<MachinesState>({
        loading: true,
        machines: [],
        lookingForUpdates: false,
      });
      const show = () => {
        const next = registry.get(listAtom);
        const before = state.get();
        state.set(
          keep(before, {
            ...next,
            machines: keepRows(before.machines, next.machines, (machine) => machine.environmentId),
          }),
        );
      };
      const stop = registry.subscribe(listAtom, () => queueMicrotask(show));
      show();
      return {
        get: state.get,
        subscribe: state.subscribe,
        turn: (environmentId, enabled) =>
          finish(
            environmentId,
            runAtomCommand(registry, atoms.catalog.setEnabled, { environmentId, enabled }, QUIET),
            "The machine could not be switched.",
          ),
        addRoute: (environmentId, link) =>
          finish(
            environmentId,
            runAtomCommand(
              registry,
              pair,
              { pairingUrl: link, expectedEnvironmentId: environmentId },
              QUIET,
            ),
            "This link did not work.",
          ),
        removeRoute: async (environmentId, routeId) => {
          const machine = find(environmentId);
          if (!machine) return failure(GONE);
          if (machine.routes.length < 2)
            return failure("This is the only way to the machine. Remove the machine instead.");
          return finish(
            environmentId,
            runAtomCommand(registry, atoms.catalog.removeRoute, { environmentId, routeId }, QUIET),
            "The address could not be removed.",
          );
        },
        moveRoute: async (environmentId, routeId, to) => {
          const machine = find(environmentId);
          if (!machine) return failure(GONE);
          const routeIds = machine.routes.map(({ id }) => id).filter((id) => id !== routeId);
          if (routeIds.length === machine.routes.length)
            return failure("This address is not saved any more.");
          routeIds.splice(Math.max(0, to), 0, routeId);
          return finish(
            environmentId,
            runAtomCommand(
              registry,
              atoms.catalog.reorderRoutes,
              { environmentId, routeIds },
              QUIET,
            ),
            "The order could not be changed.",
          );
        },
        changeAddress: async (environmentId, httpBaseUrl, untried = false) => {
          const who = untried ? environmentId : ((await whoIs(httpBaseUrl))?.environmentId ?? null);
          if (who === null) return failure(`Nothing answers at ${httpBaseUrl}.`);
          if (who !== environmentId)
            return failure(`Another T3 Code answers at ${httpBaseUrl}. Add it as a machine.`);
          return finish(
            environmentId,
            runAtomCommand(registry, moveAddress, { environmentId, httpBaseUrl }, QUIET),
            "The address could not be changed.",
          );
        },
        lookForUpdates,
        ...tracks,
        update: async (environmentId) => {
          const machine = find(environmentId);
          if (!machine) return failure(GONE);
          const { latest, blocked } = machine.update;
          if (latest === null || machine.version === null)
            return failure("There is no newer T3 Code for this machine.");
          if (blocked !== null) return failure(`It cannot be updated from here: ${blocked}.`);
          const input = { targetVersion: latest };
          return finish(
            environmentId,
            machine.phase === "connected"
              ? runAtomCommand(registry, atoms.server.updateServer, { environmentId, input }, QUIET)
              : runAtomCommand(
                  registry,
                  updateOutdated,
                  { environmentId, input, fromVersion: machine.version },
                  QUIET,
                ),
            "T3 Code could not be updated there.",
          );
        },
        close: stop,
      };
    },
    setPullRequestSharing: async (environmentId, allowed) =>
      commandResult(
        await runAtomCommand(
          registry,
          atoms.catalog.setPullRequestRoutingPermission,
          { environmentId, permission: allowed === "act" ? "read-write" : allowed },
          QUIET,
        ),
        hostLabel(environmentId),
        "This could not be saved.",
      ),
    sshHosts: async () => {
      const hosts = await (await import("./ssh-hosts.ts")).knownHosts();
      return hosts === null
        ? failure("Your SSH configuration could not be read.")
        : { ok: true, hosts };
    },
    addSsh: connectSsh,
    sshQuestions: questions.signal,
    answerSsh: questions.answer,
  };
}
