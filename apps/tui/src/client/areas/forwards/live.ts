/** Ports of other machines on this computer. They live as long as this client. */
import { createPreviewEnvironmentAtoms } from "@t3tools/client-runtime/state/preview";
import { createPreviewTunnelUrlReader } from "@t3tools/client-runtime/state/previewTunnel";
import { AuthTerminalOperateScope, sessionGrantsScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { allowsPreviewTunnel } from "@t3tools/contracts/managedPolicy";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type { Asker } from "../../ask.ts";
import { done, failure } from "../../errors.ts";
import { createSignal, keep, type Source } from "../../signal.ts";
import { forwardPort, type Listener, sharesPorts } from "./listener.ts";
import type { Forward, ForwardArea, Forwards, ForwardsState } from "./types.ts";

const HERE = "This machine is this computer: its ports are here already.";

export function createForwards(
  services: Asker,
  isLocal: (environmentId: EnvironmentId) => boolean,
): ForwardArea & { readonly closeForwards: () => void } {
  const { atoms, registry, hostLabel } = services;
  const preview = createPreviewEnvironmentAtoms(atoms.runtime);
  const tunnelOf = createPreviewTunnelUrlReader({
    runtime: atoms.runtime,
    registry,
    preparedConnectionAtom: atoms.session.preparedConnectionValueAtom,
  });
  const open = new Map<EnvironmentId, Source<ReadonlyArray<Forward>>>();
  const listeners = new Map<string, Listener>();
  const keyOf = (environmentId: EnvironmentId, port: number) => `${environmentId}:${port}`;
  const openOf = (environmentId: EnvironmentId) => {
    const forwards = open.get(environmentId) ?? createSignal<ReadonlyArray<Forward>>([]);
    open.set(environmentId, forwards);
    return forwards;
  };

  return {
    closeForwards: () => {
      for (const listener of listeners.values()) listener.close();
      listeners.clear();
    },
    forwards: (environmentId): Forwards => {
      const mine = openOf(environmentId);
      const unavailableAtom = Atom.make((get): string | null => {
        const host = hostLabel(environmentId);
        if (isLocal(environmentId)) return HERE;
        if (get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected")
          return `${host} is not connected.`;
        const session = AsyncResult.getOrElse(
          get(atoms.session.sessionStateAtom(environmentId)),
          () => null,
        );
        if (session !== null && !sessionGrantsScope(session, AuthTerminalOperateScope))
          return `This client may not open connections on ${host}. Pair it again with more access.`;
        const config = get(atoms.server.configValueAtom(environmentId));
        return config !== null &&
          !allowsPreviewTunnel({ settings: config.settings, managedPolicy: config.managedPolicy })
          ? `Tunnels are off on ${host}. Turn on "Preview tunnel" there under Settings, Connections.`
          : null;
      });
      const listeningAtom = Atom.make((get): ForwardsState["listening"] => {
        if (get(unavailableAtom) !== null) return [];
        const found = AsyncResult.getOrElse(
          get(preview.discoveredServers({ environmentId, input: {} })),
          () => null,
        );
        const ports = new Map(
          (found?.servers ?? []).map(({ port, processName }) => [
            port,
            { port, program: processName },
          ]),
        );
        return [...ports.values()].toSorted((left, right) => left.port - right.port);
      });
      const read = (): ForwardsState => ({
        unavailable: registry.get(unavailableAtom),
        forwards: mine.get(),
        listening: registry.get(listeningAtom),
      });
      const state = createSignal(read());
      const show = () => queueMicrotask(() => state.set(keep(state.get(), read())));
      const stops = [
        registry.subscribe(unavailableAtom, show),
        registry.subscribe(listeningAtom, show),
        mine.subscribe(show),
      ];
      return {
        get: state.get,
        subscribe: state.subscribe,
        start: async (port) => {
          if (!Number.isInteger(port) || port < 1 || port > 65_535)
            return failure("A port is a number from 1 to 65535.");
          const unavailable = registry.get(unavailableAtom);
          if (unavailable !== null) return failure(unavailable);
          const known = mine.get().find((forward) => forward.port === port);
          if (known) return { ok: true, localAddress: known.localAddress };
          const host = hostLabel(environmentId);
          const tunnel = await tunnelOf(environmentId);
          const shared = tunnel === null ? null : await sharesPorts(tunnel);
          if (shared === null)
            return failure(`${host} cannot be reached through a tunnel right now.`);
          if (shared) return failure(HERE);
          const listener = await forwardPort({
            port,
            tunnel: () => tunnelOf(environmentId),
            onTooSlow: () =>
              mine.set(
                mine.get().map((forward) =>
                  forward.port === port
                    ? {
                        ...forward,
                        problem:
                          "A connection ended, because the program here read too slowly what came.",
                      }
                    : forward,
                ),
              ),
            onResult: (reached) =>
              mine.set(
                mine.get().map((forward) =>
                  forward.port === port
                    ? {
                        ...forward,
                        state: reached ? "open" : "failing",
                        problem: reached ? null : `Nothing answers on port ${port} of ${host}.`,
                      }
                    : forward,
                ),
              ),
          });
          if (listener === null) return failure("This computer has no free port for it.");
          listeners.set(keyOf(environmentId, port), listener);
          const localAddress = `http://localhost:${listener.port}`;
          mine.set([...mine.get(), { port, localAddress, state: "open", problem: null }]);
          return { ok: true, localAddress };
        },
        stop: async (port) => {
          const key = keyOf(environmentId, port);
          listeners.get(key)?.close();
          listeners.delete(key);
          mine.set(mine.get().filter((forward) => forward.port !== port));
          return done;
        },
        close: () => {
          for (const stop of stops) stop();
        },
      };
    },
  };
}
