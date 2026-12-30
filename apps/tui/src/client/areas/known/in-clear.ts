/**
 * Machines that were connected over SSH and are used in plain http all the same, as version 0.2.1 did it. They stay so by
 * themselves: an address of the network is always tried before the tunnel.
 */
// oxlint-disable effecttsgo/global-timers -- the edge between atoms and the interface
import {
  type ConnectionCatalogEntry,
  type ConnectionRoute,
  connectionRouteId,
  connectionRouteKind,
  connectionRoutes,
  isLearned,
  routeHttpBaseUrl,
} from "@t3tools/client-runtime/connection";
import { createAuthEnvironmentAtoms } from "@t3tools/client-runtime/state/auth";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { AuthSessionId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type { Asker } from "../../ask.ts";
import { commandResult, failure } from "../../errors.ts";
import type { ForgetResult, Result } from "../../types.ts";
import type { InClear } from "./types.ts";

const QUIET = { reportFailure: false, reportDefect: false } as const;
const MOVED_MS = 20_000;

/** Somebody typed it or it was found over SSH, and others in the network can read along. Tailscale encrypts by itself. */
export const isInClear = (route: ConnectionRoute): boolean =>
  !isLearned(route) &&
  routeHttpBaseUrl(route)?.startsWith("http:") === true &&
  ["lan", "public"].includes(connectionRouteKind(route));

export function inClearOf(
  entries: Iterable<readonly [EnvironmentId, ConnectionCatalogEntry]>,
  /** The names of `ssh` behind which a machine was found. */
  seen: Readonly<Record<string, string>>,
): ReadonlyArray<InClear> {
  return [...entries].flatMap(([environmentId, entry]) => {
    const host = Object.keys(seen).find((name) => seen[name] === environmentId);
    const route = connectionRoutes(entry).find(isInClear);
    return host === undefined || route === undefined || !entry.enabled
      ? []
      : [{ environmentId, name: entry.target.label, host, address: routeHttpBaseUrl(route)! }];
  });
}

export function createInClear(
  services: Asker,
  seen: Atom.Atom<Readonly<Record<string, string>>>,
  /** Signs in through a tunnel, which is one more way to the machine then. */
  signIn: (host: string, expected: EnvironmentId) => Promise<Result>,
) {
  const { atoms, registry } = services;
  const auth = createAuthEnvironmentAtoms(atoms.runtime);
  const atom = Atom.make((get) =>
    inClearOf(get(atoms.catalog.catalogValueAtom).entries, get(seen)),
  );
  const sessionAtom = (id: EnvironmentId) => atoms.session.sessionStateAtom(id);
  const sessionOf = (id: EnvironmentId) =>
    AsyncResult.getOrElse(registry.get(sessionAtom(id)), () => null)?.sessionId ?? null;
  /** Comes back once the machine is there with another sign-in, or after a while. */
  const signedInAnew = (id: EnvironmentId, before: AuthSessionId | null) =>
    new Promise<boolean>((resolve) => {
      const phaseAtom = atoms.presentations.connectionPhaseAtom(id);
      const isNew = () => {
        const now = sessionOf(id);
        return registry.get(phaseAtom) === "connected" && now !== null && now !== before;
      };
      const look = () =>
        queueMicrotask(() => {
          if (isNew()) finish(true);
        });
      const finish = (moved: boolean) => {
        clearTimeout(limit);
        for (const stop of stops) stop();
        resolve(moved);
      };
      const limit = setTimeout(() => finish(isNew()), MOVED_MS);
      const stops = [
        registry.subscribe(phaseAtom, look),
        registry.subscribe(sessionAtom(id), look),
      ];
      look();
    });

  return {
    atom,
    /** Drafts and threads stay: the machine is never taken out of the list, only its way changes. */
    toTunnel: async (environmentId: EnvironmentId): Promise<ForgetResult> => {
      const machine = registry.get(atom).find((one) => one.environmentId === environmentId);
      const entry = registry.get(atoms.catalog.catalogValueAtom).entries.get(environmentId);
      if (!machine || !entry) return failure("This machine is not used in plain text any more.");
      const { name, host } = machine;
      const before = sessionOf(environmentId);
      const signed = await signIn(host, environmentId);
      if (!signed.ok) return signed;
      for (const route of connectionRoutes(entry).filter(isInClear)) {
        const removed = await runAtomCommand(
          registry,
          atoms.catalog.removeRoute,
          { environmentId, routeId: connectionRouteId(route.target) },
          QUIET,
        );
        const result = commandResult(removed, name, `The old address of ${name} is still saved.`);
        if (!result.ok) return result;
      }
      const stays = `The old sign-in could not be ended. “Who may use it” of ${name} lists it.`;
      if (!(await signedInAnew(environmentId, before)) || before === null)
        return { ok: true, note: stays };
      const ended = await runAtomCommand(
        registry,
        auth.revokeClient,
        { environmentId, input: { sessionId: before } },
        QUIET,
      );
      return { ok: true, note: ended._tag === "Success" ? null : stays };
    },
  };
}
