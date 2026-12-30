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

/** What other clients change is noticed this often. */
const WATCH_MS = 1_000;
const BUSY_MS = 2_000;

/** Node 22 prints a warning for its built-in SQLite, which would land on the screen. */
function sqlite(): typeof NodeSqlite {
  const { emitWarning } = process;
  process.emitWarning = () => {};
  try {
    const found = process.getBuiltinModule("node:sqlite") as typeof NodeSqlite | undefined;
    if (found === undefined)
      throw new Error("T3 Code in the terminal needs Node 22.13 or Bun 1.5, or newer.");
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

export interface Store {
  readonly database: NodeSqlite.DatabaseSync;
  readonly client: string;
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
  PRAGMA user_version = 1;
`;

export function openStore(stateFolder: string, client = thisClient): Store {
  const path = NodePath.join(stateFolder, "client.sqlite");
  const open = () => {
    const database = openDatabase(path);
    database.exec(SCHEMA);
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
  let seen = version();
  const changed = () => revision.set(revision.get() + 1);
  const timer = setInterval(() => {
    const now = version();
    if (now === seen) return;
    seen = now;
    changed();
  }, WATCH_MS);
  timer.unref?.();
  return {
    database,
    client,
    revision,
    changed,
    close: () => {
      clearInterval(timer);
      database.close();
    },
  };
}

/** Whether a row's owner still runs, so its draft or claim is its own. */
export const ownedByOther = (store: Store, client: unknown): boolean =>
  typeof client === "string" && client !== store.client && clientIsRunning(client);
