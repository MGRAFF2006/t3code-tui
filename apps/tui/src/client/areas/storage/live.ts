/** The disks, the database and the last cleanup of a machine, as T3's storage page has them. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { HostResourcesSnapshot } from "@t3tools/contracts/resourceTelemetry";
import {
  canReclaimDatabase,
  databaseReclaimMinutes,
  type DatabaseStorageStatus,
  type StorageCleanupReport,
  type StorageCleanupSettings,
} from "@t3tools/contracts/settings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, ask, type Asker } from "../../ask.ts";
import { errorSentence } from "../../errors.ts";
import * as Cause from "effect/Cause";
import { createSignal, keep } from "../../signal.ts";
import type { Storage, StorageArea, StorageState } from "./types.ts";

const LOGS = "Rotated logs";
const CAPTURES = "Browser artifacts";

const disksOf = ({
  disks,
  diskFreeBytes,
  diskTotalBytes,
}: HostResourcesSnapshot): StorageState["disks"] =>
  disks?.map(({ mount, label, freeBytes, totalBytes, isT3Storage }) => ({
    name: label ?? mount,
    free: freeBytes,
    total: totalBytes,
    holdsT3: isT3Storage === true,
  })) ??
  // An older server only knows the one it is on.
  (diskFreeBytes != null && diskTotalBytes != null
    ? [{ name: "T3's disk", free: diskFreeBytes, total: diskTotalBytes, holdsT3: true }]
    : []);

const databaseOf = (
  status: DatabaseStorageStatus,
  allowed: boolean,
  host: string,
): NonNullable<StorageState["database"]> => {
  const able = canReclaimDatabase(status);
  const canReclaim = able && allowed && status.reclaimableBytes > 0;
  return {
    bytes: status.databaseBytes,
    reclaimable: status.reclaimableBytes,
    canReclaim,
    why:
      status.reclaimFailure ??
      (canReclaim
        ? null
        : status.reclaimableBytes === 0
          ? "There is nothing to reclaim."
          : able
            ? `This client may not restart T3 on ${host}. Pair it again with more access.`
            : status.incrementalVacuumEnabled
              ? "It shrinks by itself over time."
              : `T3 on ${host} cannot restart itself for it.`),
    command: status.compactCommand,
    minutes: databaseReclaimMinutes(status),
  };
};

/** Paths in a report are whole. The home folder says nothing. */
const short = (path: string) => path.replace(/^(?:\/home|\/Users)\/[^/]+(?=\/)/u, "~");

const cleanupOf = (report: StorageCleanupReport): NonNullable<StorageState["lastCleanup"]> => ({
  at: Date.parse(report.finishedAt),
  ...report.counts,
  freed: report.bytesFreed,
  entries: report.entries.map(({ kind, outcome, reason, path, threadTitle }) => ({
    what:
      kind === "logs"
        ? LOGS
        : kind === "browser-artifacts"
          ? CAPTURES
          : path === null
            ? (threadTitle ?? "Worktrees")
            : short(path),
    result: outcome,
    why: reason === "" ? null : reason,
  })),
  more: report.omittedCount,
});

const starts = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  AsyncResult.isInitial(result) && result.waiting;

/** `worktreeKeepWhen` alone deletes nothing. */
const hasRule = ({ worktreeKeepWhen: _limit, ...rules }: StorageCleanupSettings) =>
  Object.values(rules).some((rule) => rule !== null && rule !== false);

export function createStorage(services: Asker): StorageArea {
  const { atoms, registry, hostLabel } = services;
  const { server } = atoms;
  const problemOf = (result: AsyncResult.AsyncResult<unknown, unknown>, id: EnvironmentId) =>
    AsyncResult.isFailure(result) && !result.waiting
      ? errorSentence(
          Cause.squash(result.cause),
          hostLabel(id),
          "What T3 keeps there could not be read.",
        )
      : null;
  return {
    storage: (environmentId): Storage => {
      const at = { environmentId, input: {} };
      const resourcesAtom = server.liveHostResources(at);
      const databaseAtom = server.databaseStorage(at);
      const reportAtom = server.storageCleanupReport(at);
      const stateAtom = Atom.make((get): StorageState => {
        const host = hostLabel(environmentId);
        const none = {
          loading: false,
          disks: [],
          database: null,
          lastCleanup: null,
          cannotCleanUp: null,
        };
        const config = get(server.configValueAtom(environmentId));
        if (get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected")
          return { ...none, problem: `${host} is not connected.` };
        if (config === null) return { ...none, loading: true, problem: null };
        const { capabilities } = config.environment;
        const resources = get(resourcesAtom);
        const nothing = AsyncResult.initial<null, never>(false);
        const database = capabilities.databaseStorage === true ? get(databaseAtom) : nothing;
        const report = capabilities.storageCleanup === true ? get(reportAtom) : nothing;
        const status = AsyncResult.getOrElse(database, () => null);
        const last = AsyncResult.getOrElse(report, () => null);
        const known = AsyncResult.getOrElse(resources, () => null);
        return {
          loading: starts(resources) || starts(database) || starts(report),
          problem:
            problemOf(database, environmentId) ??
            problemOf(report, environmentId) ??
            problemOf(resources, environmentId),
          disks: known === null ? [] : disksOf(known),
          database:
            status === null
              ? null
              : databaseOf(
                  status,
                  get(server.reclaimDatabaseSpace.permissionAtom(environmentId)),
                  host,
                ),
          cannotCleanUp:
            capabilities.storageCleanupRun !== true
              ? `T3 on ${host} is too old to clean up on request.`
              : !get(server.runStorageCleanup.permissionAtom(environmentId))
                ? `This client may not clean up on ${host}. Pair it again with more access.`
                : hasRule(config.settings.storageCleanup)
                  ? null
                  : "No rule for cleaning up is on. They are in the settings, under Storage.",
          lastCleanup: last === null ? null : cleanupOf(last),
        };
      });
      const state = createSignal<StorageState>(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) => state.set(keep(state.get(), next)), {
        immediate: true,
      });
      return {
        get: state.get,
        subscribe: state.subscribe,
        cleanUp: async () => {
          const { cannotCleanUp } = state.get();
          if (cannotCleanUp !== null) return { ok: false, message: cannotCleanUp };
          const cleaned = await ask(
            services,
            server.runStorageCleanup,
            environmentId,
            {},
            "T3 could not clean up.",
          );
          registry.refresh(resourcesAtom);
          if (!cleaned.ok) return cleaned;
          const { removed, freed } = cleanupOf(cleaned.value);
          return { ok: true, removed, freed };
        },
        reclaim: () =>
          act(
            services,
            server.reclaimDatabaseSpace,
            environmentId,
            {},
            "The space could not be reclaimed.",
          ),
        close: stop,
      };
    },
  };
}
