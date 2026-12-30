/** Changes of a machine's settings, one after the other: T3 takes some parts whole, so each has to begin with what the one before left. */
// oxlint-disable effecttsgo/global-timers -- the edge between atoms and the interface
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerConfig } from "@t3tools/contracts/server";
import type { ServerSettingsPatch } from "@t3tools/contracts/settings";
import { applyServerSettingsPatch } from "@t3tools/shared/serverSettings";
import * as Equal from "effect/Equal";
import { ask, type Asker } from "./ask.ts";
import { done, failure } from "./errors.ts";
import type { Failure, Result } from "./types.ts";

const CATCH_UP_MS = 3_000;

export function createWrites(services: Asker, environmentId: EnvironmentId, fallback: string) {
  const { atoms, registry, hostLabel } = services;
  const configAtom = atoms.server.configValueAtom(environmentId);
  /** The settings T3 sends to everybody come after its answer. */
  const caughtUp = (isThere: (config: ServerConfig) => boolean) =>
    new Promise<void>((resolve) => {
      const there = () => {
        const config = registry.get(configAtom);
        return config !== null && isThere(config);
      };
      const finish = () => {
        clearTimeout(limit);
        stop();
        resolve();
      };
      const limit = setTimeout(finish, CATCH_UP_MS);
      const stop = registry.subscribe(configAtom, () => {
        if (there()) queueMicrotask(finish);
      });
      if (there()) finish();
    });
  let last: Promise<unknown> = Promise.resolve();
  return {
    caughtUp,
    inOrder: <A extends Result>(
      /** Why it cannot be done now. */
      blocked: (config: ServerConfig) => string | null,
      work: (config: ServerConfig) => Promise<A>,
    ): Promise<A | Failure> => {
      const next = last.then(async (): Promise<A | Failure> => {
        const config = registry.get(configAtom);
        if (config === null) return failure(`${hostLabel(environmentId)} is still loading.`);
        const why = blocked(config);
        return why === null ? work(config) : failure(why);
      });
      last = next.catch(() => {});
      return next;
    },
    write: async (
      patch: ServerSettingsPatch,
      /** Whether it arrived. Left out: the settings are those of the answer, or the change would do nothing any more. */
      isThere?: (config: ServerConfig) => boolean,
    ): Promise<Result> => {
      const { updateSettings } = atoms.server;
      const result = await ask(services, updateSettings, environmentId, { patch }, fallback);
      if (!result.ok) return result;
      await caughtUp(
        isThere ??
          (({ settings }) =>
            Equal.equals(settings, result.value) ||
            Equal.equals(applyServerSettingsPatch(settings, patch), settings)),
      );
      return done;
    },
  };
}
