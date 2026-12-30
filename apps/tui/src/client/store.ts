/**
 * Drafts and unsent messages in one SQLite file, shared by every terminal client of this person. SQLite's own lock
 * makes each change whole and is released by the system when a client dies.
 */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers, effecttsgo/global-date -- runs before the Effect runtime exists
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type * as NodeSqlite from "node:sqlite";
import { clientIsRunning, privateFolder, thisClient } from "./files.ts";
import { createSignal } from "./signal.ts";
import type { Signal } from "./types.ts";
import { NAME } from "../name.ts";

/** Other clients are noticed by the file they write. This is only for folders that tell nobody, such as shared ones. */
const WATCH_MS = 30_000;
const NOTICED_MS = 50;
const BUSY_MS = 2_000;
const SCHEMA_VERSION = 2;
/**
 * How long a client stands still for a lock of another one. The keyboard waits with the interface, and everything that
 * T3 sends waits with the worker, so both would rather try again.
 */
export const PATIENCE_MS = 100;
const AGAIN_MS = 200;

/** Node 22 prints a warning for its built-in SQLite, which would land on the screen. */
function sqlite(): typeof NodeSqlite {
  const { emitWarning } = process;
  process.emitWarning = () => {};
  try {
    const found = process.getBuiltinModule("node:sqlite") as typeof NodeSqlite | undefined;
    if (found === undefined) throw new Error(`${NAME} needs Node 22.13 or Bun 1.5, or newer.`);
    return found;
  } finally {
    process.emitWarning = emitWarning;
  }
}

export function openDatabase(path: string): NodeSqlite.DatabaseSync {
  privateFolder(NodePath.dirname(path));
  // SQLite gives its side files the mode of the main one, so that one is private first.
  NodeFS.closeSync(NodeFS.openSync(path, "a", 0o600));
  NodeFS.chmodSync(path, 0o600);
  const database = new (sqlite().DatabaseSync)(path);
  database.exec(
    `PRAGMA busy_timeout = ${BUSY_MS}; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;`,
  );
  return database;
}

/** Runs `change` as one step that no other client can interleave with. */
export function transaction<A>(database: NodeSqlite.DatabaseSync, change: () => A): A {
  database.exec("BEGIN IMMEDIATE");
  try {
    const value = change();
    database.exec("COMMIT");
    return value;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

/** Runs `work` with another patience for the locks of other clients than the store has otherwise. */
export function patiently<A>({ database, patience }: Store, ms: number, work: () => A): A {
  database.exec(`PRAGMA busy_timeout = ${ms}`);
  try {
    return work();
  } finally {
    database.exec(`PRAGMA busy_timeout = ${patience}`);
  }
}

/** Runs `work` again until the disk takes it, but no longer than `ms` or until `given up`. Throws what it said last. */
export async function soon<A>(work: () => A, ms: number, givenUp: () => boolean): Promise<A> {
  const begun = performance.now();
  for (;;)
    try {
      return work();
    } catch (error) {
      if (performance.now() - begun < ms && !givenUp())
        await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));
      if (performance.now() - begun >= ms || givenUp()) throw error;
    }
}

/** Runs `work` until the disk takes it. For what nobody waits for and must happen all the same. */
export function eventually(work: () => void): void {
  try {
    work();
  } catch {
    setTimeout(() => eventually(work), AGAIN_MS);
  }
}

export interface Store {
  readonly database: NodeSqlite.DatabaseSync;
  readonly client: string;
  readonly folder: string;
  readonly patience: number;
  /** Counts up when this or another client changed something. */
  readonly revision: Signal<number>;
  /** Call after a change of one's own. */
  readonly changed: () => void;
  readonly close: () => void;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS drafts (
    key TEXT NOT NULL,
    client TEXT NOT NULL,
    text TEXT NOT NULL,
    attachments TEXT NOT NULL DEFAULT '[]',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (key, client)
  );
  CREATE TABLE IF NOT EXISTS outbox (
    position INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    environment_id TEXT NOT NULL,
    thread_id TEXT NOT NULL,
    command_id TEXT NOT NULL,
    message TEXT NOT NULL,
    attempted INTEGER NOT NULL DEFAULT 0,
    problem TEXT,
    claimed_by TEXT
  );
  CREATE TABLE IF NOT EXISTS stash (
    id TEXT PRIMARY KEY,
    environment_id TEXT NOT NULL,
    text TEXT NOT NULL,
    attachments TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS picks (
    key TEXT PRIMARY KEY,
    selection TEXT NOT NULL
  );
  PRAGMA user_version = ${SCHEMA_VERSION};
`;

export function openStore(stateFolder: string, client = thisClient, patience = BUSY_MS): Store {
  const path = NodePath.join(stateFolder, "client.sqlite");
  const open = () => {
    const database = openDatabase(path);
    // Only the first start writes here, so a later one also works while another client holds the lock.
    if (database.prepare("PRAGMA user_version").get()?.user_version !== SCHEMA_VERSION)
      database.exec(SCHEMA);
    database.exec(`PRAGMA busy_timeout = ${patience}`);
    return database;
  };
  let database: NodeSqlite.DatabaseSync;
  try {
    database = open();
  } catch (error) {
    // A damaged file is kept beside a new one, so starting always works and nothing is destroyed.
    if (!(error instanceof Error && /not a database|malformed/u.test(error.message))) throw error;
    NodeFS.renameSync(path, `${path}.damaged-${Date.now()}`);
    for (const suffix of ["-wal", "-shm"]) NodeFS.rmSync(path + suffix, { force: true });
    database = open();
  }
  const revision = createSignal(0);
  const versionOf = database.prepare("PRAGMA data_version");
  const version = () => versionOf.get()?.data_version;
  let seen: unknown = version();
  // Whoever listens reads the file again. When that does not work now, the timer tries it once more.
  const changed = () => {
    try {
      revision.set(revision.get() + 1);
    } catch {
      seen = undefined;
    }
  };
  const look = () => {
    try {
      const now = version();
      if (now === seen) return;
      seen = now;
    } catch {
      return;
    }
    changed();
  };
  const timer = setInterval(look, WATCH_MS);
  timer.unref?.();
  let noticed: ReturnType<typeof setTimeout> | null = null;
  let watcher: NodeFS.FSWatcher | null = null;
  try {
    watcher = NodeFS.watch(stateFolder, { persistent: false }, (_event, name) => {
      if (name !== null && !name.startsWith("client.sqlite")) return;
      noticed ??= setTimeout(() => {
        noticed = null;
        look();
      }, NOTICED_MS);
    });
    watcher.on("error", () => watcher?.close());
  } catch {
    // The system has no watch left to give.
  }
  return {
    database,
    client,
    folder: stateFolder,
    patience,
    revision,
    changed,
    close: () => {
      clearInterval(timer);
      if (noticed !== null) clearTimeout(noticed);
      watcher?.close();
      database.close();
    },
  };
}

/** Whether a row's owner still runs, so its draft or claim is its own. */
export const ownedByOther = (store: Store, client: unknown): boolean =>
  typeof client === "string" && client !== store.client && clientIsRunning(client);
