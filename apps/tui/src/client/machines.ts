/** Saved machines: signing in to this one, pairing with others, following a restarted server, and forgetting. */
// oxlint-disable effecttsgo/global-timers -- the edge between atoms and the interface
import {
  ConnectionOnboarding,
  connectionRoutes,
  routeHttpBaseUrl,
} from "@t3tools/client-runtime/connection";
import { Persistence } from "@t3tools/client-runtime/platform";
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import { createAuthEnvironmentAtoms } from "@t3tools/client-runtime/state/auth";
import { createRuntimeCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { Atoms } from "./atoms.ts";
import { commandResult, done, failure } from "./errors.ts";
import { findLocalServer, issuePairingCode, type LocalServer, readRunningServer } from "./local.ts";
import type { ForgetResult, Overview, Result, Signal } from "./types.ts";

const CONNECT_WAIT_MS = 15_000;
const LOCAL_CHECK_MS = 1_000;
const QUIET = { reportFailure: false } as const;

export interface Machines {
  readonly connectLocal: () => Promise<Result>;
  readonly signInLocal: () => Promise<Result>;
  readonly pair: (url: string) => Promise<Result>;
  readonly retry: (environmentId: EnvironmentId) => void;
  readonly forget: (environmentId: EnvironmentId) => Promise<ForgetResult>;
  readonly close: () => void;
}

export function createMachines(input: {
  readonly atoms: Atoms;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly home: string;
  readonly overview: Signal<Overview>;
  readonly hostLabel: (environmentId: EnvironmentId) => string;
}): Machines {
  const { atoms, registry, home, overview, hostLabel } = input;
  const auth = createAuthEnvironmentAtoms(atoms.runtime);
  const register = createRuntimeCommand(atoms.runtime, {
    label: "tui:pair",
    execute: (pairing: ConnectionOnboarding.PairingConnectionInput) =>
      ConnectionOnboarding.ConnectionOnboarding.pipe(
        Effect.flatMap((onboarding) => onboarding.registerPairing(pairing)),
      ),
  });
  const moveAddress = createRuntimeCommand(atoms.runtime, {
    label: "tui:move-address",
    execute: (change: ConnectionOnboarding.BearerConnectionUpdateInput) =>
      ConnectionOnboarding.ConnectionOnboarding.pipe(
        Effect.flatMap((onboarding) => onboarding.updateBearer(change)),
      ),
  });

  const phaseOf = (environmentId: EnvironmentId) =>
    registry.get(atoms.presentations.connectionPhaseAtom(environmentId));
  /** Access that merely ran out may be renewed without asking. Access someone took away may not. */
  const ranOut = (environmentId: EnvironmentId) =>
    AsyncResult.getOrElse(registry.get(atoms.catalog.stateAtom(environmentId)), () => null)
      ?.lastFailure?.failureCause === "session_expired";

  /** Waits for a verdict: connected, refused, or still trying after a while. */
  const settled = (environmentId: EnvironmentId) =>
    new Promise<Result>((resolve) => {
      const finish = (result: Result) => {
        clearTimeout(limit);
        stop();
        resolve(result);
      };
      const problem = () =>
        overview.get().hosts.find((host) => host.environmentId === environmentId)?.problem ??
        `${hostLabel(environmentId)} did not answer. Check that it is awake and T3 Code is running there.`;
      const check = () => {
        const phase = phaseOf(environmentId);
        if (phase === "connected") finish(done);
        else if (phase === "error" || phase === "unsupported") finish(failure(problem()));
      };
      const limit = setTimeout(() => finish(failure(problem())), CONNECT_WAIT_MS);
      const stop = registry.subscribe(atoms.presentations.connectionPhaseAtom(environmentId), () =>
        queueMicrotask(check),
      );
      queueMicrotask(check);
    });

  const ready = () =>
    new Promise<void>((resolve) => {
      let stop = () => {};
      const check = () => {
        const { _tag } = registry.get(atoms.catalog.catalogAtom);
        const { isReady } = registry.get(atoms.catalog.catalogValueAtom);
        if (!isReady && _tag !== "Failure") return;
        stop();
        resolve();
      };
      stop = registry.subscribe(atoms.catalog.catalogAtom, () => queueMicrotask(check));
      check();
    });

  let local: LocalServer | null = null;

  const pairLocal = async (server: LocalServer): Promise<Result> => {
    const issued = await issuePairingCode(server);
    if (!issued.ok) return issued;
    return commandResult(
      await runAtomCommand(
        registry,
        register,
        {
          host: server.origin,
          pairingCode: issued.code,
          expectedEnvironmentId: EnvironmentId.make(server.environmentId),
        },
        QUIET,
      ),
      "This machine",
      "T3 Code on this machine refused this client.",
    );
  };

  /** Points saved access at the server's present address and wakes it. Never asks for new access. */
  const follow = async (server: LocalServer): Promise<"saved" | "unknown"> => {
    const environmentId = EnvironmentId.make(server.environmentId);
    const entry = registry.get(atoms.catalog.catalogValueAtom).entries.get(environmentId);
    if (!entry) return "unknown";
    const saved = connectionRoutes(entry).map(routeHttpBaseUrl);
    if (!saved.some((url) => url !== null && new URL(url).origin === server.origin))
      await runAtomCommand(
        registry,
        moveAddress,
        { environmentId, httpBaseUrl: server.origin },
        QUIET,
      );
    else if (phaseOf(environmentId) !== "connected")
      await runAtomCommand(registry, atoms.catalog.retryNow, environmentId, QUIET);
    return "saved";
  };

  // The supervisor retries the saved address on its own. It cannot know that a restarted server
  // listens elsewhere or is back already.
  let checking = false;
  const checkLocal = async () => {
    if (local === null || checking) return;
    const phase = phaseOf(EnvironmentId.make(local.environmentId));
    if (phase === "connected" || phase === "error") return;
    checking = true;
    try {
      if (readRunningServer(home)?.startedAt === local.startedAt) return;
      const server = await findLocalServer(home);
      if ("ok" in server || server.environmentId !== local.environmentId) return;
      setLocal(server);
      await follow(server);
    } finally {
      checking = false;
    }
  };
  // Only while it is away. A timer that runs all day costs a laptop its sleep.
  let localTimer: ReturnType<typeof setInterval> | null = null;
  let stopWatching = () => {};
  const setLocal = (server: LocalServer | null) => {
    local = server;
    stopWatching();
    if (localTimer !== null) clearInterval(localTimer);
    localTimer = null;
    if (server === null) return;
    const phaseAtom = atoms.presentations.connectionPhaseAtom(
      EnvironmentId.make(server.environmentId),
    );
    stopWatching = registry.subscribe(
      phaseAtom,
      (phase) => {
        if ((phase === "connected") === (localTimer === null)) return;
        if (localTimer !== null) clearInterval(localTimer);
        localTimer =
          phase === "connected" ? null : setInterval(() => void checkLocal(), LOCAL_CHECK_MS);
        localTimer?.unref?.();
      },
      { immediate: true },
    );
  };

  const removedHere = (environmentId: EnvironmentId) =>
    atoms
      .run(
        registry,
        Persistence.ConnectionTargetStore.pipe(Effect.flatMap((store) => store.listRemoved)),
      )
      .then(
        (removed) => removed.includes(environmentId),
        () => false,
      );

  /** `asked` when the person chose to sign in, rather than the client on its start. */
  const connect = async (asked: boolean): Promise<Result> => {
    const server = await findLocalServer(home);
    if ("ok" in server) return server;
    await ready();
    const { problem } = overview.get();
    if (problem !== null) return failure(problem);
    const environmentId = EnvironmentId.make(server.environmentId);
    if ((await follow(server)) === "unknown") {
      if (!asked && (await removedHere(environmentId)))
        return failure("You removed this machine here. Sign in to use it again.");
      const paired = await pairLocal(server);
      if (!paired.ok) return paired;
      setLocal(server);
      return settled(environmentId);
    }
    setLocal(server);
    const result = await settled(environmentId);
    if (result.ok || phaseOf(environmentId) !== "error" || !(asked || ranOut(environmentId)))
      return result;
    const paired = await pairLocal(server);
    return paired.ok ? settled(environmentId) : paired;
  };
  let connecting: Promise<Result> | null = null;

  /**
   * Ends this client's access on the server, so a copied credential is worth nothing. T3 ends no sign-in for itself that has
   * no key of this client, as those through SSH.
   */
  const endAccess = async (environmentId: EnvironmentId): Promise<"ended" | "stays" | "away"> => {
    if (phaseOf(environmentId) !== "connected") return "away";
    const thumbprint = await atoms
      .run(
        registry,
        ManagedRelay.ManagedRelayDpopSigner.pipe(Effect.flatMap((signer) => signer.thumbprint)),
      )
      .catch(() => null);
    if (thumbprint === null) return "stays";
    const ended = await runAtomCommand(
      registry,
      auth.revokeConnectDevice,
      { environmentId, input: { proofKeyThumbprint: thumbprint } },
      QUIET,
    );
    return ended._tag === "Success" && ended.value.revoked ? "ended" : "stays";
  };

  return {
    connectLocal: () =>
      (connecting ??= connect(false).finally(() => {
        connecting = null;
      })),
    signInLocal: async () => {
      await connecting;
      return connect(true);
    },
    pair: async (url) => {
      await ready();
      const paired = await runAtomCommand(registry, register, { pairingUrl: url }, QUIET);
      if (paired._tag !== "Success")
        return commandResult(paired, "That machine", "This pairing link did not work.");
      return settled(paired.value);
    },
    retry: (environmentId) =>
      void runAtomCommand(registry, atoms.catalog.retryNow, environmentId, QUIET),
    forget: async (environmentId) => {
      const label = hostLabel(environmentId);
      const ended = await endAccess(environmentId);
      const removed = await runAtomCommand(registry, atoms.catalog.remove, environmentId, QUIET);
      const result = commandResult(removed, label, `${label} could not be removed.`);
      if (!result.ok) return result;
      if (local?.environmentId === environmentId) setLocal(null);
      return {
        ok: true,
        note: {
          ended: null,
          stays: `${label} is removed. Its sign-in there runs out within 30 days; “Who may use it” of another client ends it now.`,
          away: `${label} was not reached. Remove this client there too.`,
        }[ended],
      };
    },
    close: () => setLocal(null),
  };
}
