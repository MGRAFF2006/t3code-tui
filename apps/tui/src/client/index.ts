/**
 * The client as the interface sees it. This file and what it imports stay small: they run before the first screen, on
 * the thread of the keyboard. Everything that knows T3 runs in the worker, `live.ts`.
 */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers, effecttsgo/global-date, effecttsgo/crypto-random-uuid -- runs before the Effect runtime exists
import * as NodePath from "node:path";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { dropFiles } from "./attachments.ts";
import { messageFrom, openThread, storedAnswer, watchedAreas } from "./boxes.ts";
import { createDrafts, newThreadDraft } from "./drafts.ts";
import { clientFolders, readText, writeText } from "./files.ts";
import { createSignal } from "./signal.ts";
import { openStore } from "./store.ts";
import type { Overview, Result, T3Client, ThreadRow } from "./types.ts";
import { createBridge, type StartWorker } from "./worker/bridge.ts";

export interface ClientOptions {
  /** Keeps every file of this client under one folder instead of the usual places. */
  readonly folder?: string;
  /** The T3 home of this machine's server. `~/.t3` or `T3CODE_HOME` when left out. */
  readonly t3Home?: string;
  /** Another way to start the worker, for tests. */
  readonly startWorker?: StartWorker;
}

const SAVE_OVERVIEW_MS = 2_000;
/** How long the sentence about a restarted worker stays after everything is back. */
const RESTARTED_MS = 5_000;
const OVERVIEW_VERSION = 1;
const EMPTY: Overview = {
  problem: null,
  freshness: "cached",
  hosts: [],
  projects: [],
  threads: [],
};

function savedOverview(path: string, drafts: ReadonlySet<string>): Overview {
  try {
    const { version, overview } = JSON.parse(readText(path) ?? "{}") as {
      version?: number;
      overview?: Overview;
    };
    if (version !== OVERVIEW_VERSION || overview === undefined) return EMPTY;
    return {
      problem: null,
      freshness: "cached",
      hosts: overview.hosts.map((host) => ({ ...host, phase: "connecting", problem: null })),
      projects: overview.projects,
      threads: overview.threads.map((row) => ({
        ...row,
        hasDraft: drafts.has(row.key),
        terminalRunning: false,
      })),
    };
  } catch {
    return EMPTY;
  }
}

/** Only what the program was doing, no message: that could hold an address with a token. */
const crashText = (cause: unknown) =>
  cause instanceof Error
    ? `${new Date().toISOString()} ${cause.name}\n${(cause.stack ?? "")
        .split("\n")
        .filter((line) => line.trimStart().startsWith("at "))
        .join("\n")}\n`
    : `${new Date().toISOString()} no reason given\n`;

export function createClient(options: ClientOptions = {}): T3Client {
  const folders = clientFolders(options.folder);
  const store = openStore(folders.state);
  const drafts = createDrafts(store, {
    add: (source) => bridge.call("attach", [source]),
    drop: dropFiles(folders.state),
  });
  const overviewFile = NodePath.join(folders.cache, "overview.json");
  const saved = savedOverview(overviewFile, drafts.keys.get());
  const overview = createSignal(saved);
  const bridge = createBridge({
    input: () => ({ folders, t3Home: options.t3Home, overview: overview.get() }),
    onStored: ({ key, text }) => drafts.sent(key, text),
    onGone: (cause) => {
      try {
        writeText(NodePath.join(folders.state, "last-crash.txt"), crashText(cause));
      } catch {
        // The person is told either way.
      }
    },
    ...(options.startWorker ? { start: options.startWorker } : {}),
  });
  const watched = bridge.watch("overview", [], saved);

  let rows = new WeakMap<ThreadRow, ThreadRow>();
  const withDraft = (row: ThreadRow): ThreadRow => {
    const hasDraft = drafts.keys.get().has(row.key);
    if (row.hasDraft === hasDraft) return row;
    let marked = rows.get(row);
    if (marked === undefined) {
      marked = { ...row, hasDraft };
      rows.set(row, marked);
    }
    return marked;
  };
  let forgetting: ReturnType<typeof setTimeout> | null = null;
  const show = () => {
    const now = watched.get();
    if (bridge.problem.get() !== null && now.freshness === "live")
      forgetting ??= setTimeout(() => {
        forgetting = null;
        bridge.problem.set(null);
      }, RESTARTED_MS);
    overview.set({
      ...now,
      problem: bridge.problem.get() ?? now.problem,
      threads: now.threads.map(withDraft),
    });
  };
  const stops = [
    watched.subscribe(show),
    bridge.problem.subscribe(show),
    drafts.keys.subscribe(() => {
      // A mark is right or wrong for a row until the drafts change.
      rows = new WeakMap();
      show();
    }),
  ];

  let saving: ReturnType<typeof setTimeout> | null = null;
  const save = () => {
    if (saving !== null) clearTimeout(saving);
    saving = null;
    try {
      writeText(
        overviewFile,
        JSON.stringify({ version: OVERVIEW_VERSION, overview: overview.get() }),
      );
    } catch {
      // Only the next start is slower without it.
    }
  };
  stops.push(
    overview.subscribe(() => {
      saving ??= setTimeout(save, SAVE_OVERVIEW_MS);
    }),
  );

  const act = (method: string, ...args: ReadonlyArray<unknown>) =>
    bridge.call<Result>(method, args);
  let closed = false;
  return {
    ...watchedAreas(bridge),
    overview,
    open: (ref) => {
      const key = `${ref.environmentId}:${ref.threadId}`;
      return openThread(
        bridge,
        drafts,
        ref,
        overview.get().threads.find((row) => row.key === key),
      );
    },
    newDraft: (environmentId, projectId) => drafts.open(newThreadDraft(environmentId, projectId)),
    startThread: (input) => {
      const { environmentId, projectId, text } = input;
      drafts.flush();
      const draft = drafts.open(newThreadDraft(environmentId, projectId));
      const message = messageFrom(draft, text);
      const threadId = crypto.randomUUID() as ThreadId;
      return bridge.call("startThread", [{ ...input, ...message, threadId }], {
        id: message.id,
        stored: { ...storedAnswer(message.id, "send"), ref: { environmentId, threadId } },
      });
    },
    loadOlder: () => act("loadOlder"),
    commits: (ref, base) => bridge.call("commits", [ref, base]),
    branches: (environmentId, projectId, query) =>
      bridge.call("branches", [environmentId, projectId, query]),
    scratch: (environmentId) => bridge.call("scratch", [environmentId]),
    settle: (ref, settled) => act("settle", ref, settled),
    snooze: (ref, time) => act("snooze", ref, time),
    markUnread: (ref) => act("markUnread", ref),
    rename: (ref, title) => act("rename", ref, title),
    connectLocal: () => act("connectLocal"),
    signInLocal: () => act("signInLocal"),
    pair: (url) => act("pair", url),
    retry: (environmentId) => void act("retry", environmentId),
    forget: async (environmentId) => {
      const forgotten = await bridge.call<Awaited<ReturnType<T3Client["forget"]>>>("forget", [
        environmentId,
      ]);
      if (forgotten.ok) drafts.forget(environmentId);
      return forgotten;
    },
    close: async () => {
      if (closed) return;
      closed = true;
      for (const stop of stops) stop();
      if (forgetting !== null) clearTimeout(forgetting);
      drafts.flush();
      save();
      await bridge.close();
      store.close();
    },
  };
}
