// oxlint-disable effecttsgo/global-fetch -- this is where the shared HTTP client gets its transport
/** What client-runtime needs from this machine, and the shared services this client uses from it. */
import {
  Connection,
  ConnectionBlockedError,
  Connectivity,
  Wakeups,
} from "@t3tools/client-runtime/connection";
import { ClientCapabilities, PlatformConnectionSource } from "@t3tools/client-runtime/platform";
import { ManagedRelay } from "@t3tools/client-runtime/relay";
import { layerRemoteHttpClient } from "@t3tools/client-runtime/rpc";
import { EnvironmentServers } from "@t3tools/client-runtime/state/server";
import { EnvironmentShells, ShellSnapshotLoader } from "@t3tools/client-runtime/state/shell";
import {
  BoundedThreadSnapshotLoader,
  EnvironmentThreads,
  ThreadCommandQueue,
  ThreadHistoryController,
} from "@t3tools/client-runtime/state/threads";
import {
  PullRequestDiffLoader,
  PullRequestRefreshes,
} from "@t3tools/client-runtime/state/pull-requests";
import { VcsStatuses } from "@t3tools/client-runtime/state/vcs";
import { RelayMobileClientId } from "@t3tools/contracts/relay";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Socket from "effect/socket/Socket";
import * as Stream from "effect/Stream";
import { layerSsh, type SshQuestions } from "./areas/machines/ssh.ts";
import type { Attention } from "./attention.ts";
import * as Cache from "./cache.ts";
import type { ClientFolders } from "./files.ts";
import * as Storage from "./storage.ts";
import { NAME } from "../name.ts";

/**
 * The relay changes a sign-in into access to a machine only for the browser sign-in of T3's apps
 * (`exchangeDpopAccessToken` in infra/relay). It refuses the one that `t3 connect login` gets.
 */
const noConnect = new ConnectionBlockedError({
  reason: "unsupported",
  detail:
    "T3 Connect only works in T3's own apps. Add the machine over SSH, or pair it with `t3 pair`.",
});

const layerCapabilities = Layer.mergeAll(
  Connectivity.layer({ status: Effect.succeed("unknown"), changes: Stream.empty }),
  Wakeups.layer({ changes: Stream.empty }),
  Layer.succeed(PlatformConnectionSource.PlatformConnectionSource, { registrations: Stream.empty }),
  Layer.succeed(ClientCapabilities.CloudSession, {
    identity: Effect.succeedNone,
    clerkToken: Effect.fail(noConnect),
  }),
  Layer.succeed(ClientCapabilities.PrimaryEnvironmentAuth, { bearerToken: Effect.succeedNone }),
  Layer.succeed(ClientCapabilities.RelayDeviceIdentity, { deviceId: Effect.succeedNone }),
  Layer.succeed(ClientCapabilities.ClientPresentation, {
    metadata: { label: NAME, surface: "cli", deviceType: "desktop" },
  }),
);

/** Parts of the server configuration this client reads. The rest would cost a decode on every start. */
const CONFIG_PARTS = {
  omitKeybindings: true,
  sparseSettings: true,
  providerCatalogsOnDemand: true,
  providerCatalogDigests: true,
  providerStatusDeltas: true,
  modelCapabilityProfiles: true,
  usageLimitSources: true,
} as const;

export const layer = (folders: ClientFolders, ssh: SshQuestions, { activity }: Attention) => {
  const base = Layer.mergeAll(
    Storage.layer(folders.config),
    Cache.layer(folders.cache),
    // A redirect could carry a pairing code or a token to another host. T3 servers never answer with one.
    layerRemoteHttpClient((input, init) => globalThis.fetch(input, { ...init, redirect: "error" })),
    Socket.layerWebSocketConstructorGlobal,
    SecureRandom.layerWebCrypto,
    Digest.layerWebCrypto,
    layerCapabilities,
    // Anything printed would land in the middle of the screen.
    Logger.layer([]),
  );
  const host = layerSsh(folders.config, ssh).pipe(Layer.provideMerge(base));
  // Without a cloud sign-in nothing is ever asked of this address.
  const relay = ManagedRelay.layer({
    relayUrl: "https://relay.t3.codes",
    clientId: RelayMobileClientId,
  }).pipe(Layer.provideMerge(Storage.layerSigner(folders.config)), Layer.provideMerge(host));
  return Layer.mergeAll(ThreadCommandQueue.layer, activity.layerReporter).pipe(
    Layer.provideMerge(EnvironmentShells.layer),
    Layer.provideMerge(VcsStatuses.layer),
    Layer.provideMerge(PullRequestRefreshes.layer),
    Layer.provideMerge(Layer.mergeAll(EnvironmentThreads.layer, EnvironmentServers.layer())),
    Layer.provideMerge(
      Layer.mergeAll(
        ShellSnapshotLoader.layer,
        BoundedThreadSnapshotLoader.layer,
        ThreadHistoryController.layer,
        PullRequestDiffLoader.layer,
      ),
    ),
    Layer.provideMerge(Connection.layerWithOptions(CONFIG_PARTS)),
    Layer.provideMerge(activity.layerObserver),
    Layer.provideMerge(relay),
  );
};
