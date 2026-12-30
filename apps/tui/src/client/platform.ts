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
import * as Cache from "./cache.ts";
import type { ClientFolders } from "./files.ts";
import * as Storage from "./storage.ts";

const notHere = (what: string) =>
  new ConnectionBlockedError({
    reason: "unsupported",
    detail: `The terminal client cannot open ${what} connections yet. Pair that machine with \`t3 pair\`.`,
  });

const layerCapabilities = Layer.mergeAll(
  Connectivity.layer({ status: Effect.succeed("unknown"), changes: Stream.empty }),
  Wakeups.layer({ changes: Stream.empty }),
  Layer.succeed(PlatformConnectionSource.PlatformConnectionSource, { registrations: Stream.empty }),
  Layer.succeed(ClientCapabilities.CloudSession, {
    identity: Effect.succeedNone,
    clerkToken: Effect.fail(notHere("T3 Connect")),
  }),
  Layer.succeed(ClientCapabilities.PrimaryEnvironmentAuth, { bearerToken: Effect.succeedNone }),
  Layer.succeed(ClientCapabilities.RelayDeviceIdentity, { deviceId: Effect.succeedNone }),
  Layer.succeed(ClientCapabilities.ClientPresentation, {
    metadata: { label: "T3 Code terminal", surface: "cli", deviceType: "desktop" },
  }),
  Layer.succeed(ClientCapabilities.SshEnvironmentGateway, {
    provision: Effect.fn("TuiSsh.provision")(() => Effect.fail(notHere("SSH"))),
    prepare: Effect.fn("TuiSsh.prepare")(() => Effect.fail(notHere("SSH"))),
    disconnect: Effect.fn("TuiSsh.disconnect")(() => Effect.void),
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
} as const;

export const layer = (folders: ClientFolders) => {
  const host = Layer.mergeAll(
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
  // Without a cloud sign-in nothing is ever asked of this address.
  const relay = ManagedRelay.layer({
    relayUrl: "https://relay.t3.codes",
    clientId: RelayMobileClientId,
  }).pipe(Layer.provideMerge(Storage.layerSigner(folders.config)), Layer.provideMerge(host));
  return ThreadCommandQueue.layer.pipe(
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
    Layer.provideMerge(relay),
  );
};
