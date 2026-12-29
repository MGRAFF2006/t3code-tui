/**
 * Messages on disk from before they leave until the server answers. Every entry keeps one command id for life. The
 * server answers a repeated id from its receipt, so a second attempt, even by another client, cannot send twice.
 */
// oxlint-disable effecttsgo/node-builtin-import -- plain file access
import * as NodePath from "node:path";
import { listFiles, readText, removeFile, writeText } from "./files.ts";
import { createSignal } from "./signal.ts";
import type { Delivery, Signal } from "./types.ts";

export interface OutboxEntry {
  readonly version: 1;
  /** The message id. */
  readonly id: string;
  readonly commandId: string;
  readonly environmentId: string;
  readonly threadId: string;
  readonly text: string;
  readonly delivery: Delivery;
  readonly modelSelection: unknown;
  readonly runtimeMode: string;
  readonly interactionMode: string;
  readonly createdAt: string;
  /** It may have reached the server. */
  readonly attempted: boolean;
  /** The server refused it. */
  readonly problem: string | null;
  /** Set when this message starts a thread. */
  readonly start: {
    readonly projectId: string;
    readonly title: string;
    readonly worktree: {
      readonly projectCwd: string;
      readonly baseBranch: string;
      readonly fromOrigin: boolean;
    } | null;
  } | null;
}

export interface Outbox extends Signal<ReadonlyArray<OutboxEntry>> {
  /** Returns once the entry is on disk; throws when it cannot be written. */
  readonly put: (entry: OutboxEntry) => void;
  readonly remove: (id: string) => void;
}

function readEntry(path: string): OutboxEntry | null {
  try {
    const value = JSON.parse(readText(path) ?? "null") as Partial<OutboxEntry> | null;
    return value?.version === 1 &&
      typeof value.id === "string" &&
      typeof value.commandId === "string" &&
      typeof value.environmentId === "string" &&
      typeof value.threadId === "string" &&
      typeof value.text === "string"
      ? (value as OutboxEntry)
      : null;
  } catch {
    return null;
  }
}

export function createOutbox(stateFolder: string): Outbox {
  const folder = NodePath.join(stateFolder, "outbox");
  const path = (id: string) => NodePath.join(folder, `${encodeURIComponent(id)}.json`);
  const entries = createSignal<ReadonlyArray<OutboxEntry>>(
    listFiles(folder, ".json")
      .flatMap((file) => readEntry(file) ?? [])
      .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)),
  );
  return {
    get: entries.get,
    subscribe: entries.subscribe,
    put: (entry) => {
      writeText(path(entry.id), JSON.stringify(entry));
      const known = entries.get().some((item) => item.id === entry.id);
      entries.set(
        known
          ? entries.get().map((item) => (item.id === entry.id ? entry : item))
          : [...entries.get(), entry],
      );
    },
    remove: (id) => {
      removeFile(path(id));
      if (entries.get().some((item) => item.id === id))
        entries.set(entries.get().filter((item) => item.id !== id));
    },
  };
}
