import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Host } from "../../types.ts";
import type { StorageArea, StorageState } from "./types.ts";

const DAY = 86_400_000;
const GB = 1024 ** 3;
const MB = 1024 ** 2;

/** This computer can shrink its database itself. Another machine has to do it by hand. */
export function fakeStorage(
  simulation: Simulation,
  now: number,
  hosts: () => ReadonlyArray<Host>,
): StorageArea {
  const machines = new Map<EnvironmentId, Source<StorageState>>();
  const start = (canReclaim: boolean): StorageState => ({
    loading: false,
    problem: null,
    disks: [
      { name: "/", free: 38 * GB, total: 480 * GB, holdsT3: true },
      { name: "Samsung T7", free: 1_210 * GB, total: 1_860 * GB, holdsT3: false },
    ],
    database: {
      bytes: 11.7 * GB,
      reclaimable: 4.2 * GB,
      canReclaim,
      why: canReclaim ? null : "T3 Code there was started by hand, so it cannot restart itself.",
      command: "t3 doctor --compact",
      minutes: 4,
    },
    cannotCleanUp: null,
    lastCleanup: {
      at: now - DAY,
      removed: 3,
      kept: 1,
      failed: 1,
      freed: 2.4 * GB,
      entries: [
        {
          what: "~/.t3/worktrees/scoreboard/golden-score",
          result: "removed",
          why: "Its pull request is merged.",
        },
        {
          what: "~/.t3/worktrees/scoreboard/half-done",
          result: "kept",
          why: "It has changes that are not committed.",
        },
        {
          what: "~/.t3/worktrees/judo-club-site/old",
          result: "failed",
          why: "A program still uses the folder.",
        },
        { what: "Rotated logs", result: "removed", why: "Older than 14 days." },
        { what: "Browser captures", result: "removed", why: "Older than 30 days." },
      ],
      more: 0,
    },
  });
  return {
    storage: (environmentId) => {
      const local = hosts().find((host) => host.environmentId === environmentId)?.local === true;
      const state = machines.get(environmentId) ?? createSignal(start(local));
      machines.set(environmentId, state);
      return {
        get: state.get,
        subscribe: state.subscribe,
        cleanUp: () =>
          simulation.act("storage.cleanUp", environmentId, () => {
            const [entry] = state.get().lastCleanup!.entries;
            state.set({
              ...state.get(),
              lastCleanup: {
                at: now,
                removed: 1,
                kept: 0,
                failed: 0,
                freed: 310 * MB,
                entries: [{ ...entry!, what: "~/.t3/worktrees/scoreboard/timer" }],
                more: 0,
              },
            });
            return { ok: true as const, removed: 1, freed: 310 * MB };
          }),
        reclaim: () =>
          simulation.act("storage.reclaim", environmentId, () => {
            const database = state.get().database!;
            if (!database.canReclaim) return fail(database.why!);
            state.set({
              ...state.get(),
              database: {
                ...database,
                bytes: database.bytes - database.reclaimable,
                reclaimable: 0,
                canReclaim: false,
                why: "There is nothing to reclaim.",
              },
            });
            return { ok: true as const };
          }),
        close: () => {},
      };
    },
  };
}
