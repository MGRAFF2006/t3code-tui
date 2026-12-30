/**
 * Machines behind SSH. `@t3tools/ssh` signs in and keeps the tunnel, as in the desktop app. Unlike there, nothing is
 * installed or started on the other machine before a person said yes to it, and nothing there is ever stopped.
 */
// oxlint-disable effecttsgo/crypto-random-uuid, effecttsgo/node-builtin-import -- a small file of this client
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  bootstrapRemoteBearerSession,
  fetchRemoteSessionState,
} from "@t3tools/client-runtime/authorization";
import {
  ConnectionBlockedError,
  ConnectionTransientError,
} from "@t3tools/client-runtime/connection";
import { fetchRemoteEnvironmentDescriptor } from "@t3tools/client-runtime/environment";
import { ClientCapabilities } from "@t3tools/client-runtime/platform";
import { AuthStandardClientScopes } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  DesktopSshEnvironmentBootstrap,
  DesktopSshEnvironmentTarget,
} from "@t3tools/contracts/ipc";
import * as Net from "@t3tools/shared/Net";
import { SshPasswordPrompt } from "@t3tools/ssh/auth";
import { SshPasswordPromptError } from "@t3tools/ssh/errors";
import { type RemoteT3RunnerOptions, SshEnvironmentManager } from "@t3tools/ssh/tunnel";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type * as Path from "effect/Path";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import serverPackage from "../../../../../server/package.json" with { type: "json" };
import { readText, writeText } from "../../files.ts";
import { offerFor, readRemote, type Remote } from "../known/remote.ts";
import { SshFinder, type SshQuestions } from "./ssh.ts";
import { startProblem } from "./ssh-reason.ts";
import { layerReady } from "./ssh-ready.ts";
import { Allowed, layerAllowed } from "./ssh-spawn.ts";
import { layerTied } from "./tied.ts";

/** Servers record which client started them, and only that one stops them. It has to outlive restarts. */
function launcherId(folder: string): string {
  const path = NodePath.join(folder, "ssh-launcher-id");
  const stored = readText(path)?.trim() ?? "";
  if (/^[0-9a-f]{32}$/u.test(stored)) return stored;
  const id = crypto.randomUUID().replaceAll("-", "");
  writeText(path, `${id}\n`);
  return id;
}

/** What goes on a machine that has none. */
export const NEWEST: string = serverPackage.version;

/** What to install on a machine without T3 Code. The variable is the desktop app's, for a server from source. */
const runner = Effect.map(Allowed, ({ start }): RemoteT3RunnerOptions => {
  const script = process.env.T3CODE_DEV_REMOTE_T3_SERVER_ENTRY_PATH?.trim();
  return script ? { nodeScriptPath: script } : { archiveVersion: start ?? NEWEST };
});

const keyOf = ({ alias, hostname, username, port }: DesktopSshEnvironmentTarget) =>
  `${username ?? ""}@${alias || hostname}:${port ?? ""}`;

/** Machines where a person said yes to starting T3 Code. It is started again when this client comes back later. */
function createStarts(folder: string) {
  const path = NodePath.join(folder, "ssh-starts.json");
  const read = (): Readonly<Record<string, string>> => {
    try {
      const all: unknown = JSON.parse(readText(path) ?? "{}");
      return typeof all === "object" && all !== null ? (all as Record<string, string>) : {};
    } catch {
      return {};
    }
  };
  return {
    of: (key: string): string | null => {
      const version = Object.hasOwn(read(), key) ? read()[key] : undefined;
      return typeof version === "string" ? version : null;
    },
    set: (key: string, version: string | null) => {
      const { [key]: _before, ...others } = read();
      writeText(path, JSON.stringify(version === null ? others : { ...others, [key]: version }));
    },
  };
}

const isRefusedPrompt = Schema.is(SshPasswordPromptError);
const cannotPrepare = (cause: unknown) => {
  const message = cause instanceof Error ? cause.message : String(cause);
  // A connection that was cancelled must not ask again by itself.
  return isRefusedPrompt(cause)
    ? new ConnectionBlockedError({ reason: "authentication", detail: message })
    : new ConnectionTransientError({
        reason: "remote-unavailable",
        detail: `Could not reach T3 Code over SSH: ${message}`,
      });
};
const otherMachine = (label: string) =>
  new ConnectionBlockedError({
    reason: "configuration",
    detail: `That host reaches ${label}, a different machine. Add it as its own machine instead.`,
  });

type Needs =
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient
  | Net.NetService
  | SshPasswordPrompt;

const doesNotRun = (target: DesktopSshEnvironmentTarget) =>
  new ConnectionTransientError({
    reason: "remote-unavailable",
    detail: `T3 Code does not run on ${target.alias || target.hostname}. Start it there with \`t3 serve\`, or connect the machine again and say yes to starting it.`,
  });

const makeGateway = Effect.fn("TuiSsh.make")(function* (folder: string) {
  const starts = createStarts(folder);
  const seen = new Map<string, Remote>();
  const manager = yield* SshEnvironmentManager;
  const context = yield* Effect.context<Needs>();

  const ensure = Effect.fn("TuiSsh.ensure")(function* (
    target: DesktopSshEnvironmentTarget,
    options: { readonly issuePairingToken: boolean; readonly claimTunnel?: boolean },
  ) {
    const key = keyOf(target);
    const attempt = (start: string | null) => {
      const allowed: Allowed = {
        start,
        found: (output) => {
          const remote = readRemote(output, target.hostname);
          if (remote !== null) seen.set(key, remote);
        },
      };
      return manager
        .ensureEnvironment(target, options)
        .pipe(Effect.provideService(Allowed, allowed), Effect.result);
    };
    const before = seen.get(key);
    seen.delete(key);
    const looked = yield* attempt(null);
    // An open tunnel is used again without another look.
    if (looked._tag === "Success") {
      if (!seen.has(key) && before) seen.set(key, before);
      return looked.success;
    }
    const remote = seen.get(key);
    if (remote?.state !== "idle") return yield* cannotPrepare(looked.failure);
    const version = starts.of(key);
    if (version === null) return yield* doesNotRun(target);
    const offer = offerFor(remote, version);
    // The yes was for another one. This one would have to be downloaded, so it is asked again.
    if (offer.installs && offer.version !== version) return yield* doesNotRun(target);
    const started = yield* attempt(offer.version);
    if (started._tag === "Success") return started.success;
    const said = started.failure instanceof Error ? started.failure.message : "";
    const why = startProblem(said, target.alias || target.hostname, offer.version);
    return why === null
      ? yield* cannotPrepare(started.failure)
      : yield* new ConnectionTransientError({ reason: "remote-unavailable", detail: why });
  });

  const identify = Effect.fn("TuiSsh.identify")(function* (
    { httpBaseUrl }: DesktopSshEnvironmentBootstrap,
    expected: EnvironmentId | undefined,
  ) {
    const descriptor = yield* fetchRemoteEnvironmentDescriptor({ httpBaseUrl }).pipe(
      Effect.mapError(cannotPrepare),
    );
    return expected !== undefined && descriptor.environmentId !== expected
      ? yield* otherMachine(descriptor.label)
      : descriptor;
  });

  const provision = Effect.fn("TuiSsh.provision")(function* (
    target: DesktopSshEnvironmentTarget,
    expected?: EnvironmentId,
    claimTunnel = false,
  ) {
    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const bootstrap = yield* restore(ensure(target, { issuePairingToken: true, claimTunnel }));
        const claim = bootstrap.tunnelClaim;
        const finish = (retain: boolean) =>
          claim === undefined ? Effect.void : manager.finishTunnelClaim(claim, retain);
        return yield* restore(
          Effect.gen(function* () {
            // The machine is checked before the one-time code is spent.
            const descriptor = yield* identify(bootstrap, expected);
            if (bootstrap.pairingToken === null)
              return yield* new ConnectionBlockedError({
                reason: "authentication",
                detail: `${descriptor.label} did not give this client access.`,
              });
            const access = yield* bootstrapRemoteBearerSession({
              httpBaseUrl: bootstrap.httpBaseUrl,
              credential: bootstrap.pairingToken,
              clientMetadata: { label: "T3 Code terminal", surface: "cli", deviceType: "desktop" },
            }).pipe(Effect.mapError(cannotPrepare));
            return {
              environmentId: descriptor.environmentId,
              label: descriptor.label,
              bootstrap,
              bearerToken: access.access_token,
              finishTunnelClaim: finish,
            };
          }),
        ).pipe(Effect.onError(() => finish(false)));
      }),
    );
  });

  const look = Effect.fn("TuiSsh.look")(function* (target: DesktopSshEnvironmentTarget) {
    const reached = yield* ensure(target, { issuePairingToken: false, claimTunnel: true }).pipe(
      Effect.result,
    );
    const remote = seen.get(keyOf(target)) ?? null;
    if (reached._tag === "Success") {
      const { httpBaseUrl, tunnelClaim } = reached.success;
      return { remote, tunnel: { httpBaseUrl, claim: tunnelClaim ?? null } };
    }
    if (remote?.state === "idle") return { remote, tunnel: null };
    return yield* reached.failure;
  });

  const finder = SshFinder.of({
    look: Effect.fn("TuiSsh.find")(function* (target) {
      return yield* look(target);
    }, Effect.provide(context)),
    code: Effect.fn("TuiSsh.code")(function* (target) {
      const { pairingToken, tunnelClaim } = yield* ensure(target, {
        issuePairingToken: true,
        claimTunnel: true,
      });
      // Whoever looked holds the tunnel as long as it is needed.
      if (tunnelClaim !== undefined) yield* manager.finishTunnelClaim(tunnelClaim, false);
      if (pairingToken !== null) return pairingToken;
      return yield* new ConnectionBlockedError({
        reason: "authentication",
        detail: `${target.alias} did not give this client access.`,
      });
    }, Effect.provide(context)),
    release: Effect.fn("TuiSsh.release")(function* (claim) {
      yield* manager.finishTunnelClaim(claim, false);
    }, Effect.provide(context)),
    allowStart: Effect.fn("TuiSsh.allowStart")(function* (target, version) {
      const before = starts.of(keyOf(target));
      yield* Effect.try({
        try: () => starts.set(keyOf(target), version),
        catch: () =>
          new ConnectionTransientError({
            reason: "remote-unavailable",
            detail: "This computer could not note your yes. Check the free disk space.",
          }),
      });
      return before;
    }),
  });

  const gateway = ClientCapabilities.SshEnvironmentGateway.of({
    provision: Effect.fn("TuiSsh.add")(function* (target, expected) {
      return yield* provision(target, expected, true);
    }, Effect.provide(context)),
    prepare: Effect.fn("TuiSsh.prepare")(function* ({
      target,
      expectedEnvironmentId,
      bearerToken,
    }) {
      if (bearerToken !== undefined) {
        const bootstrap = yield* ensure(target, { issuePairingToken: false });
        yield* identify(bootstrap, expectedEnvironmentId);
        const session = yield* fetchRemoteSessionState({
          httpBaseUrl: bootstrap.httpBaseUrl,
          bearerToken,
        }).pipe(Effect.mapError(cannotPrepare));
        const granted: ReadonlyArray<string> = session.permissions ?? session.scopes ?? [];
        if (
          session.authenticated &&
          AuthStandardClientScopes.every((scope) => granted.includes(scope))
        )
          return { bootstrap, bearerToken };
      }
      return yield* provision(target, expectedEnvironmentId);
    }, Effect.provide(context)),
    disconnect: Effect.fn("TuiSsh.disconnect")(function* (target) {
      yield* manager.disconnectEnvironment(target).pipe(Effect.mapError(cannotPrepare));
    }, Effect.provide(context)),
  });
  return Context.make(ClientCapabilities.SshEnvironmentGateway, gateway).pipe(
    Context.add(SshFinder, finder),
  );
});

export const layerGateway = (folder: string, questions: SshQuestions) =>
  Layer.effectContext(makeGateway(folder)).pipe(
    Layer.provide(
      SshEnvironmentManager.layer({
        resolveCliRunner: runner,
        resolveLauncherId: Effect.sync(() => launcherId(folder)),
      }),
    ),
    Layer.provide(Layer.succeed(SshPasswordPrompt, questions.service)),
    Layer.provide(Net.layer),
    Layer.provide(layerReady),
    Layer.provide(layerAllowed),
    Layer.provide(layerTied),
    Layer.provide(NodeServices.layer),
  );
