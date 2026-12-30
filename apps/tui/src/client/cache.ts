/** Threads and machine settings from the last run, so they open before the server answers. */
// oxlint-disable effecttsgo/node-builtin-import -- plain cache files
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import {
  decodeOrDiscardOrchestrationCache,
  decodeStoredThreadSnapshot,
  makeStoredShellSnapshotEncoder,
  makeStoredThreadSnapshotEncoder,
  makeThreadCacheWriteOrder,
  ORCHESTRATION_CACHE_SCHEMA_VERSION,
  Persistence,
  storedThreadIsOlderThan,
} from "@t3tools/client-runtime/platform";
import { decodeStoredShellSnapshot } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ServerConfig } from "@t3tools/contracts/server";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { fileName, listFiles, readText, removeFile, writeText } from "./files.ts";

type Operation = Persistence.ConnectionPersistenceError["operation"];

const StoredServerConfig = Schema.fromJsonString(
  Schema.Struct({
    schemaVersion: Schema.Literal(1),
    environmentId: EnvironmentId,
    config: ServerConfig,
  }),
);
const decodeServerConfig = Schema.decodeEffect(StoredServerConfig);
const encodeServerConfig = Schema.encodeEffect(StoredServerConfig);

const KEEP_THREADS = 200;
/**
 * T3 wants its list saved every ten seconds, all of it: megabytes with thousands of threads, all day while an agent works.
 * A list that is a minute old only means a few more changes to fetch at the next start.
 */
const SHELL_EVERY_MS = 60_000;

const failed = (operation: Operation) => (cause: unknown) =>
  new Persistence.ConnectionPersistenceError({
    operation,
    message: `Could not ${operation.replaceAll("-", " ")}: ${String(cause)}`,
  });

export const cacheOf = (cacheFolder: string, environmentId: string) =>
  NodePath.join(cacheFolder, fileName(environmentId));

export const layer = (cacheFolder: string) =>
  Layer.effect(
    Persistence.EnvironmentCacheStore,
    Effect.gen(function* () {
      const at = (environmentId: string, ...rest: ReadonlyArray<string>) =>
        NodePath.join(cacheOf(cacheFolder, environmentId), ...rest);
      const threadPath = (environmentId: string, threadId: string) =>
        at(environmentId, "threads", `${fileName(threadId)}.json`);
      const read = (path: string, operation: Operation) =>
        Effect.try({ try: () => readText(path), catch: failed(operation) });
      const write = (path: string, contents: string, operation: Operation) =>
        Effect.try({ try: () => writeText(path, contents), catch: failed(operation) });
      const remove = (path: string, operation: Operation) =>
        Effect.try({ try: () => removeFile(path), catch: failed(operation) });
      const load = <A, B, E>(input: {
        readonly path: string;
        readonly operation: Operation;
        readonly decode: (raw: string) => Effect.Effect<A, E>;
        readonly select: (value: A) => Option.Option<B>;
      }) =>
        read(input.path, input.operation).pipe(
          Effect.flatMap((raw) =>
            raw === null
              ? Effect.succeedNone
              : decodeOrDiscardOrchestrationCache(
                  input.decode(raw).pipe(Effect.map(input.select)),
                  remove(input.path, input.operation),
                ),
          ),
        );
      const encodeShell = makeStoredShellSnapshotEncoder({ rowsPerChunk: 32 });
      const encodeThread = makeStoredThreadSnapshotEncoder({ format: "compact" });
      const order = makeThreadCacheWriteOrder();
      type Shell = Parameters<Persistence.EnvironmentCacheStore["Service"]["saveShell"]>;
      const scope = yield* Effect.scope;
      /** When the list of a machine was written last, and the one that waits for its turn. */
      const shells = new Map<string, { writtenAt: number; waiting: Shell | null }>();
      const writeShell = Effect.fn("TuiCache.writeShell")(function* (environmentId: string) {
        const known = shells.get(environmentId);
        if (!known?.waiting) return;
        const [id, snapshot, origin] = known.waiting;
        known.waiting = null;
        known.writtenAt = performance.now();
        const encoded = yield* encodeShell({
          schemaVersion: ORCHESTRATION_CACHE_SCHEMA_VERSION,
          environmentId: id,
          snapshot,
          ...(origin === undefined ? {} : { origin }),
        }).pipe(Effect.mapError(failed("save-shell")));
        yield* write(at(id, "shell.json"), encoded, "save-shell");
      });
      yield* Effect.addFinalizer(() =>
        Effect.forEach([...shells.keys()], (id) => Effect.ignore(writeShell(id)), {
          discard: true,
        }),
      );
      const dropOldThreads = (environmentId: string) => {
        const files = listFiles(at(environmentId, "threads"), ".json");
        if (files.length <= KEEP_THREADS) return;
        const dated = files.map((path) => ({
          path,
          time: NodeFS.statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0,
        }));
        for (const { path } of dated.toSorted((a, b) => b.time - a.time).slice(KEEP_THREADS))
          removeFile(path);
      };
      return Persistence.EnvironmentCacheStore.of({
        loadShell: Effect.fn("TuiCache.loadShell")((environmentId) =>
          Effect.ignore(writeShell(environmentId)).pipe(
            Effect.andThen(
              load({
                path: at(environmentId, "shell.json"),
                operation: "load-shell",
                decode: decodeStoredShellSnapshot,
                select: (stored) =>
                  stored.environmentId !== environmentId
                    ? Option.none()
                    : Option.some(
                        stored.origin === undefined
                          ? stored.snapshot
                          : { ...stored.snapshot, origin: stored.origin },
                      ),
              }),
            ),
          ),
        ),
        saveShell: Effect.fn("TuiCache.saveShell")(function* (...shell) {
          const [environmentId] = shell;
          const known = shells.get(environmentId) ?? { writtenAt: -Infinity, waiting: null };
          shells.set(environmentId, known);
          const isAsked = known.waiting !== null;
          known.waiting = shell;
          const wait = known.writtenAt + SHELL_EVERY_MS - performance.now();
          if (wait <= 0) yield* writeShell(environmentId);
          else if (!isAsked)
            yield* Effect.sleep(wait).pipe(
              Effect.andThen(Effect.ignore(writeShell(environmentId))),
              Effect.forkIn(scope),
            );
        }),
        loadThread: Effect.fn("TuiCache.loadThread")((environmentId, threadId) =>
          load({
            path: threadPath(environmentId, threadId),
            operation: "load-thread",
            decode: decodeStoredThreadSnapshot,
            select: (stored) =>
              stored.environmentId === environmentId && stored.threadId === threadId
                ? Option.some(stored.snapshot)
                : Option.none(),
          }),
        ),
        saveThread: Effect.fn("TuiCache.saveThread")(function* (environmentId, snapshot) {
          const threadId = snapshot.projection.thread.id;
          yield* order.save(
            environmentId,
            threadId,
            Effect.fnUntraced(function* (isLatest) {
              const encoded = yield* encodeThread({ environmentId, threadId, snapshot }).pipe(
                Effect.mapError(failed("save-thread")),
              );
              if (!isLatest()) return;
              const path = threadPath(environmentId, threadId);
              // Too large to keep: an older copy must not open in its place.
              yield* Option.match(encoded, {
                onNone: () => remove(path, "save-thread"),
                onSome: (contents) => write(path, contents, "save-thread"),
              });
              dropOldThreads(environmentId);
            }),
          );
        }),
        saveThreadIfNewer: Effect.fn("TuiCache.saveThreadIfNewer")(
          function* (environmentId, snapshot, wanted) {
            const threadId = snapshot.projection.thread.id;
            const path = threadPath(environmentId, threadId);
            const encoded = yield* encodeThread({ environmentId, threadId, snapshot }).pipe(
              Effect.mapError(failed("save-thread")),
            );
            if (Option.isNone(encoded) || !wanted()) return false;
            const stored = (yield* read(path, "save-thread")) ?? undefined;
            if (!storedThreadIsOlderThan(stored, snapshot)) return false;
            yield* write(path, encoded.value, "save-thread");
            return true;
          },
        ),
        removeThread: Effect.fn("TuiCache.removeThread")((environmentId, threadId) =>
          Effect.suspend(() => {
            order.removeThread(environmentId, threadId);
            return remove(threadPath(environmentId, threadId), "remove-thread");
          }),
        ),
        loadServerConfig: Effect.fn("TuiCache.loadServerConfig")((environmentId) =>
          load({
            path: at(environmentId, "server.json"),
            operation: "load-server-config",
            decode: decodeServerConfig,
            select: (stored) =>
              stored.environmentId === environmentId ? Option.some(stored.config) : Option.none(),
          }),
        ),
        saveServerConfig: Effect.fn("TuiCache.saveServerConfig")(function* (environmentId, config) {
          const encoded = yield* encodeServerConfig({
            schemaVersion: 1,
            environmentId,
            config,
          }).pipe(Effect.mapError(failed("save-server-config")));
          yield* write(at(environmentId, "server.json"), encoded, "save-server-config");
        }),
        // The client has no branch picker yet, so branch lists are not kept.
        loadVcsRefs: Effect.fn("TuiCache.loadVcsRefs")(() => Effect.succeedNone),
        saveVcsRefs: Effect.fn("TuiCache.saveVcsRefs")(() => Effect.void),
        removeVcsRefs: Effect.fn("TuiCache.removeVcsRefs")(() => Effect.void),
        clearVcsRefs: Effect.fn("TuiCache.clearVcsRefs")(() => Effect.void),
        clear: Effect.fn("TuiCache.clear")((environmentId) =>
          Effect.suspend(() => {
            order.clearEnvironment(environmentId);
            shells.delete(environmentId);
            return remove(cacheOf(cacheFolder, environmentId), "clear-environment");
          }),
        ),
      });
    }),
  );
