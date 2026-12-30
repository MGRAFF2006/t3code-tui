/** Machines behind SSH, as the desktop app reaches them: `@t3tools/ssh` starts T3 Code there and keeps the tunnel. */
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
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type * as Path from "effect/Path";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import serverPackage from "../../../../../server/package.json" with { type: "json" };
import { readText, writeText } from "../../files.ts";
import { createSignal } from "../../signal.ts";
import type { Signal } from "../../types.ts";
import type { SshQuestion } from "./types.ts";

export interface SshQuestions {
  readonly signal: Signal<{ readonly questions: ReadonlyArray<SshQuestion> }>;
  readonly answer: (id: string, answer: string | null) => void;
  readonly service: SshPasswordPrompt["Service"];
}

export function createSshQuestions(): SshQuestions {
  const signal = createSignal<{ readonly questions: ReadonlyArray<SshQuestion> }>({
    questions: [],
  });
  let asked = 0;
  const waiting = new Map<string, (answer: string | null) => void>();
  const drop = (id: string) => {
    waiting.delete(id);
    const { questions } = signal.get();
    if (questions.some((question) => question.id === id))
      signal.set({ questions: questions.filter((question) => question.id !== id) });
  };
  return {
    signal,
    answer: (id, answer) => waiting.get(id)?.(answer),
    service: {
      isAvailable: true,
      request: ({ destination, prompt, attempt }) =>
        Effect.callback<string | null, SshPasswordPromptError>((resume) => {
          const id = `ssh-${(asked += 1)}`;
          waiting.set(id, (answer) => {
            drop(id);
            resume(
              answer === null
                ? Effect.fail(
                    new SshPasswordPromptError({
                      message: `Signing in to ${destination} was cancelled.`,
                    }),
                  )
                : Effect.succeed(answer),
            );
          });
          signal.set({
            questions: [...signal.get().questions, { id, destination, prompt, attempt }],
          });
          return Effect.sync(() => drop(id));
        }),
    },
  };
}

/** Servers record which client started them, and only that one stops them. It has to outlive restarts. */
function launcherId(folder: string): string {
  const path = NodePath.join(folder, "ssh-launcher-id");
  const stored = readText(path)?.trim() ?? "";
  if (/^[0-9a-f]{32}$/u.test(stored)) return stored;
  const id = crypto.randomUUID().replaceAll("-", "");
  writeText(path, `${id}\n`);
  return id;
}

/** What to install on a machine without T3 Code. The variable is the desktop app's, for a server from source. */
const runner = (): RemoteT3RunnerOptions => {
  const script = process.env.T3CODE_DEV_REMOTE_T3_SERVER_ENTRY_PATH?.trim();
  return script ? { nodeScriptPath: script } : { archiveVersion: serverPackage.version };
};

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

const makeGateway = Effect.gen(function* () {
  const manager = yield* SshEnvironmentManager;
  const context = yield* Effect.context<Needs>();

  const ensure = (
    target: DesktopSshEnvironmentTarget,
    options: { readonly issuePairingToken: boolean; readonly claimTunnel?: boolean },
  ) => manager.ensureEnvironment(target, options).pipe(Effect.mapError(cannotPrepare));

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

  return ClientCapabilities.SshEnvironmentGateway.of({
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
});

export const layerSsh = (folder: string, questions: SshQuestions) =>
  Layer.effect(ClientCapabilities.SshEnvironmentGateway, makeGateway).pipe(
    Layer.provide(
      SshEnvironmentManager.layer({
        resolveCliRunner: Effect.sync(runner),
        resolveLauncherId: Effect.sync(() => launcherId(folder)),
      }),
    ),
    Layer.provide(Layer.succeed(SshPasswordPrompt, questions.service)),
    Layer.provide(Net.layer),
    Layer.provide(NodeServices.layer),
  );
