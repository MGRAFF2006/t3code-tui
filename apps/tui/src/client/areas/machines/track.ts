/**
 * Moving a machine between T3's two release tracks. Each track has commits the other one lacks, so the machine's database
 * must be known to the release it moves to. The same rules as `updateEverything.logic.ts` in apps/web, which no package shares.
 */
import { refusedUpdateReason, type ServerUpdateState } from "@t3tools/client-runtime/state/server";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  machineUnavailableReason,
  managedMachineUpdateDenial,
  type UpdatableMachine,
} from "@t3tools/client-runtime/update-servers";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerConfig } from "@t3tools/contracts/server";
import { cliReleaseChannelOf } from "@t3tools/shared/cliRelease";
import { compareSemverVersions } from "@t3tools/shared/semver";
import { type Asker, askQuery } from "../../ask.ts";
import { commandResult, failure } from "../../errors.ts";
import type { Failure, Result } from "../../types.ts";
import type { ReleaseTrack, TrackMove } from "./types.ts";

export type TrackMachine = UpdatableMachine & { readonly updateState: ServerUpdateState };

interface Release {
  readonly version: string;
  readonly databaseMigration?: number | undefined;
}

/** null for a preview, which belongs to neither. */
export const trackOf = (version: string): ReleaseTrack | null => {
  const channel = cliReleaseChannelOf(version);
  return channel === "preview" ? null : channel;
};
const channelOf = (to: ReleaseTrack) => (to === "nightly" ? "nightly" : "latest");
const nameOf = (track: ReleaseTrack) => (track === "nightly" ? "Nightly" : "Stable");

/** Why it cannot move there from here, and what to type on that machine where that helps. */
export function whyNot(
  machine: TrackMachine,
  config: ServerConfig,
  to: ReleaseTrack,
  release: Release,
): { readonly why: string; readonly command: string | null } | null {
  const { serverVersion, databaseMigration, platform, capabilities } = config.environment;
  const { serverSelfUpdate, desktopAppChannelSwitch } = capabilities;
  const { version } = release;
  const no = (why: string, command: string | null = null) => ({ why, command });
  const byHand = `t3 update --channel ${to}`;
  const from = trackOf(serverVersion);
  if (from === null) return no("It runs a preview, which belongs to neither track.", byHand);
  const reason =
    machineUnavailableReason(machine) ?? managedMachineUpdateDenial(config, version) ?? null;
  if (reason !== null) return no(`It cannot be moved from here: ${reason}.`);
  if (serverSelfUpdate === undefined)
    return no("T3 Code there cannot update itself. The command does it on that machine.", byHand);
  if (serverSelfUpdate === "desktop-managed") {
    if (desktopAppChannelSwitch !== true)
      return no("The desktop app runs it. Change the update track in its settings there.");
    if (platform.os === "darwin")
      return no("The Mac app runs it, and only that can change its track.");
  }
  if (databaseMigration === undefined)
    return no(`It is too old to check its database. Update it on ${nameOf(from)} first.`);
  if (release.databaseMigration === undefined)
    return no(`${version} does not say which database it knows. Wait for the next release.`);
  if (databaseMigration > release.databaseMigration)
    return no(
      `Its database has changes that ${version} does not know yet. Stay on ${nameOf(from)} until ${nameOf(to)} has them.`,
    );
  if (serverSelfUpdate === "boot-service" && compareSemverVersions(version, serverVersion) <= 0)
    return no(
      `${version} is older than what runs there, and that takes a command on that machine.`,
      `${byHand} --allow-downgrade`,
    );
  const refusal = refusedUpdateReason(config, version);
  return refusal === null ? null : no(`It cannot be moved from here: ${refusal}.`);
}

export function createTracks(
  services: Asker,
  machineOf: (environmentId: EnvironmentId) => TrackMachine | null,
) {
  const { atoms, registry, hostLabel } = services;
  const find = async (
    environmentId: EnvironmentId,
    to: ReleaseTrack,
  ): Promise<
    { readonly ok: true; readonly move: TrackMove; readonly release: Release } | Failure
  > => {
    const config = registry.get(atoms.server.configValueAtom(environmentId));
    const machine = machineOf(environmentId);
    if (config === null || machine === null)
      return failure(`${hostLabel(environmentId)} is not connected.`);
    if (config.environment.capabilities.npmReleaseLookup !== true)
      return failure("T3 Code there is too old to look for other tracks. Update it first.");
    // npm calls the stable track `latest`.
    const found = await askQuery(
      services,
      atoms.server.npmRelease({ environmentId, input: { spec: channelOf(to) } }),
      environmentId,
      "The machine could not ask npm for the newest release.",
    );
    if (!found.ok) return found;
    if (found.value === null) return failure(`npm knows no release of ${nameOf(to)}.`);
    const release = found.value;
    const not = whyNot(machine, config, to, release);
    return {
      ok: true,
      release,
      move: { version: release.version, why: not?.why ?? null, command: not?.command ?? null },
    };
  };
  return {
    lookAtTrack: async (
      environmentId: EnvironmentId,
      to: ReleaseTrack,
    ): Promise<{ readonly ok: true; readonly move: TrackMove } | Failure> => {
      const found = await find(environmentId, to);
      return found.ok ? { ok: true, move: found.move } : found;
    },
    changeTrack: async (environmentId: EnvironmentId, to: ReleaseTrack): Promise<Result> => {
      const found = await find(environmentId, to);
      if (!found.ok) return found;
      const { move, release } = found;
      if (move.why !== null) return failure(move.why);
      const byDesktop =
        registry.get(atoms.server.configValueAtom(environmentId))?.environment.capabilities
          .serverSelfUpdate === "desktop-managed";
      return commandResult(
        await runAtomCommand(
          registry,
          atoms.server.updateServer,
          {
            environmentId,
            input: {
              targetVersion: release.version,
              ...(release.databaseMigration !== undefined && {
                targetDatabaseMigration: release.databaseMigration,
              }),
              ...(byDesktop && { channel: channelOf(to) }),
            },
          },
          { reportFailure: false },
        ),
        hostLabel(environmentId),
        "T3 Code could not be moved there.",
      );
    },
  };
}
