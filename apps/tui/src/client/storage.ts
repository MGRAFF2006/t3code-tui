/** Saved machines, their credentials and this client's signing key, in private files. */
// oxlint-disable effecttsgo/node-builtin-import -- the terminal owns its credential files
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { TokenStore } from "@t3tools/client-runtime/authorization";
import {
  ConnectionTransientError,
  CredentialStore,
  makePullRequestRoutingPermissions,
  ProfileStore,
  PullRequestRoutingPermissions,
} from "@t3tools/client-runtime/connection";
import {
  ConnectionCatalogDocument,
  EMPTY_CONNECTION_CATALOG_DOCUMENT,
  forgetRemovedConnectionsInCatalog,
  lastConnectedRoutesFromCatalog,
  Persistence,
  putRemoteDpopTokenInCatalog,
  registerConnectionInCatalog,
  removeCatalogValue,
  removeConnectionFromCatalog,
  replaceCatalogValue,
  setConnectionEnabledInCatalog,
  setConnectionPinnedInCatalog,
  setLastConnectedRouteInCatalog,
  setRoutesInCatalog,
} from "@t3tools/client-runtime/platform";
import { DpopProof } from "@t3tools/client-runtime/relay";
import { DpopPublicJwk } from "@t3tools/shared/dpopCommon";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { readText, writeText } from "./files.ts";
import { openDatabase, transaction } from "./store.ts";

const CatalogJson = Schema.fromJsonString(ConnectionCatalogDocument);
const decodeCatalog = Schema.decodeSync(CatalogJson);
const encodeCatalog = Schema.encodeSync(CatalogJson);
const decodePublicJwk = Schema.decodeUnknownSync(DpopPublicJwk);

export const machinesFile = (configFolder: string) =>
  NodePath.join(configFolder, "connections.json");

/** One change at a time across clients. The system releases the lock when its client dies. */
const withLock = <A>(configFolder: string, change: () => A): A => {
  const lock = openDatabase(NodePath.join(configFolder, "lock.sqlite"));
  try {
    return transaction(lock, change);
  } catch (cause) {
    if (cause instanceof Error && cause.message.includes("database is locked"))
      throw new Error("Another terminal client is saving machines right now. Try again.", {
        cause,
      });
    throw cause;
  } finally {
    lock.close();
  }
};

/** Another running client may renew a credential, so a changed file is read again. */
function openCatalog(path: string) {
  let cached: { readonly stamp: string; readonly document: ConnectionCatalogDocument } | null =
    null;
  const stampOf = () => {
    const stat = NodeFS.statSync(path, { throwIfNoEntry: false });
    return stat === undefined ? "" : `${stat.ino}:${stat.mtimeMs}:${stat.size}`;
  };
  const read = (): ConnectionCatalogDocument => {
    const stamp = stampOf();
    if (cached?.stamp === stamp) return cached.document;
    const raw = readText(path);
    let document = EMPTY_CONNECTION_CATALOG_DOCUMENT;
    if (raw !== null) {
      try {
        document = decodeCatalog(raw);
      } catch {
        // The decoder's own message can quote credentials.
        throw new Error(
          `The saved machines in ${path} cannot be read. Move that file away and connect again.`,
        );
      }
      NodeFS.chmodSync(path, 0o600);
    }
    cached = { stamp, document };
    return document;
  };
  const update = (change: (document: ConnectionCatalogDocument) => ConnectionCatalogDocument) =>
    withLock(NodePath.dirname(path), () => {
      const document = change(read());
      writeText(path, encodeCatalog(document));
      cached = { stamp: stampOf(), document };
    });
  return { read, update };
}

type Operation = Persistence.ConnectionPersistenceError["operation"];
const text = (cause: unknown) => (cause instanceof Error ? cause.message : "Unknown error");

const make = Effect.fn("TuiStorage.make")(function* (configFolder: string) {
  const catalog = openCatalog(machinesFile(configFolder));
  const failure = (cause: unknown) =>
    new ConnectionTransientError({ reason: "remote-unavailable", detail: text(cause) });
  const read = <A>(select: (document: ConnectionCatalogDocument) => A) =>
    Effect.try({ try: () => select(catalog.read()), catch: failure });
  const update = (change: (document: ConnectionCatalogDocument) => ConnectionCatalogDocument) =>
    Effect.try({ try: () => catalog.update(change), catch: failure });
  const as =
    (operation: Operation) =>
    <A, R>(effect: Effect.Effect<A, ConnectionTransientError, R>) =>
      Effect.mapError(
        effect,
        (error) =>
          new Persistence.ConnectionPersistenceError({ operation, message: error.message }),
      );
  const routing = yield* makePullRequestRoutingPermissions({
    read: read((document) => document.githubRoutingPermissions ?? []),
    write: (githubRoutingPermissions) =>
      update((document) => ({ ...document, githubRoutingPermissions })),
  });
  return Context.make(
    Persistence.ConnectionTargetStore,
    Persistence.ConnectionTargetStore.of({
      list: read((document) => document.targets).pipe(as("list-targets")),
      listDisabled: read((document) => document.disabledEnvironmentIds).pipe(
        as("list-disabled-targets"),
      ),
      listRemoved: read((document) => document.removedEnvironmentIds ?? []).pipe(
        as("list-targets"),
      ),
      listUnlisted: read((document) => document.unlistedEnvironmentIds ?? []).pipe(
        as("list-targets"),
      ),
      listPinned: read((document) => document.pinnedEnvironmentIds).pipe(as("list-pinned-targets")),
      listLastConnectedRoutes: read(lastConnectedRoutesFromCatalog).pipe(as("list-targets")),
    }),
  ).pipe(
    Context.add(
      Persistence.ConnectionRegistrationStore,
      Persistence.ConnectionRegistrationStore.of({
        register: Effect.fn("TuiStorage.register")((registration, routes) =>
          update((document) => registerConnectionInCatalog(document, registration, routes)).pipe(
            as("register-connection"),
          ),
        ),
        setRoutes: Effect.fn("TuiStorage.setRoutes")((environmentId, routes) =>
          update((document) => setRoutesInCatalog(document, environmentId, routes)).pipe(
            as("set-connection-routes"),
          ),
        ),
        remove: Effect.fn("TuiStorage.remove")((environmentId, options) =>
          update((document) => removeConnectionFromCatalog(document, environmentId, options)).pipe(
            as("remove-connection"),
          ),
        ),
        setEnabled: Effect.fn("TuiStorage.setEnabled")((environmentId, enabled) =>
          update((document) =>
            setConnectionEnabledInCatalog(document, environmentId, enabled),
          ).pipe(as("set-connection-enabled")),
        ),
        forgetRemoved: update(forgetRemovedConnectionsInCatalog).pipe(as("remove-connection")),
        setPinned: Effect.fn("TuiStorage.setPinned")((environmentId, pinned) =>
          update((document) => setConnectionPinnedInCatalog(document, environmentId, pinned)).pipe(
            as("set-connection-pinned"),
          ),
        ),
        setLastConnectedRoute: Effect.fn("TuiStorage.setLastConnectedRoute")(
          (environmentId, routeId) =>
            update((document) =>
              setLastConnectedRouteInCatalog(document, environmentId, routeId),
            ).pipe(as("set-connection-routes")),
        ),
      }),
    ),
    Context.add(PullRequestRoutingPermissions, routing),
    Context.add(
      ProfileStore.ConnectionProfileStore,
      ProfileStore.make({
        get: (id) =>
          read((document) =>
            Option.fromUndefinedOr(document.profiles.find((item) => item.connectionId === id)),
          ),
        put: (profile) =>
          update((document) => ({
            ...document,
            profiles: replaceCatalogValue(document.profiles, (item) => item.connectionId, profile),
          })),
        remove: (id) =>
          update((document) => ({
            ...document,
            profiles: removeCatalogValue(document.profiles, (item) => item.connectionId, id),
          })),
      }),
    ),
    Context.add(
      CredentialStore.ConnectionCredentialStore,
      CredentialStore.make({
        get: (id) =>
          read((document) =>
            Option.fromUndefinedOr(
              document.credentials.find((item) => item.connectionId === id)?.credential,
            ),
          ),
        put: (connectionId, credential) =>
          update((document) => ({
            ...document,
            credentials: replaceCatalogValue(document.credentials, (item) => item.connectionId, {
              connectionId,
              credential,
            }),
          })),
        remove: (id) =>
          update((document) => ({
            ...document,
            credentials: removeCatalogValue(document.credentials, (item) => item.connectionId, id),
          })),
      }),
    ),
    Context.add(
      TokenStore.RemoteDpopAccessTokenStore,
      TokenStore.make({
        get: (environmentId) =>
          read((document) =>
            Option.fromUndefinedOr(
              document.remoteDpopTokens.find((item) => item.environmentId === environmentId),
            ),
          ),
        put: (token) => update((document) => putRemoteDpopTokenInCatalog(document, token)),
        remove: (environmentId) =>
          update((document) => ({
            ...document,
            remoteDpopTokens: removeCatalogValue(
              document.remoteDpopTokens,
              (item) => item.environmentId,
              environmentId,
            ),
          })),
      }),
    ),
  );
});

export const layer = (configFolder: string) => Layer.effectContext(make(configFolder));

/** With this key a pairing becomes a session that only this client can use and that renews itself. */
export const layerSigner = (configFolder: string) =>
  DpopProof.layerSigner({
    // The contract knows no file store; this only labels requests to T3 Connect, which this client does not use.
    keyStore: "expo-secure-store",
    loadOrCreateKey: Effect.try({
      try: () => {
        const path = NodePath.join(configFolder, "signing-key.pem");
        const pem = withLock(configFolder, () => {
          const saved = readText(path);
          if (saved !== null) return saved;
          const created = NodeCrypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" })
            .privateKey.export({ type: "pkcs8", format: "pem" })
            .toString();
          writeText(path, created);
          return created;
        });
        const key = NodeCrypto.createPrivateKey(pem);
        return {
          publicJwk: decodePublicJwk(NodeCrypto.createPublicKey(key).export({ format: "jwk" })),
          sign: (input: Uint8Array) =>
            Effect.try({
              try: () =>
                new Uint8Array(
                  NodeCrypto.sign("sha256", input, { key, dsaEncoding: "ieee-p1363" }),
                ),
              catch: (cause) =>
                new DpopProof.DpopProofError({ message: "Could not sign the request.", cause }),
            }),
        };
      },
      catch: (cause) =>
        new DpopProof.DpopProofError({ message: "Could not load this client's key.", cause }),
    }),
  });
