/**
 * The client as the interface sees it. This file and what it imports stay small: they run before the first screen.
 * Everything that talks to a server comes later from `live.ts`.
 */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers -- runs before the Effect runtime exists
import * as NodePath from "node:path";
import { createDrafts } from "./drafts.ts";
import { createAttachmentFiles } from "./attachments.ts";
import { clientFolders, readText, writeText } from "./files.ts";
import { lateAreas } from "./late-areas.ts";
import { lateThread } from "./late-thread.ts";
import type { LiveClient } from "./live.ts";
import { createOutbox } from "./outbox.ts";
import { createSignal } from "./signal.ts";
import { openStore } from "./store.ts";
import type { Failure, ModelChoice, Overview, Signal, T3Client } from "./types.ts";

export interface ClientOptions {
  /** Keeps every file of this client under one folder instead of the usual places. */
  readonly folder?: string;
  /** The T3 home of this machine's server. `~/.t3` or `T3CODE_HOME` when left out. */
  readonly t3Home?: string;
}

const SAVE_OVERVIEW_MS = 2_000;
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

export function createClient(options: ClientOptions = {}): T3Client {
  const folders = clientFolders(options.folder);
  const store = openStore(folders.state);
  const files = createAttachmentFiles(folders.state);
  const drafts = createDrafts(store, files);
  const outbox = createOutbox(store);
  const overviewFile = NodePath.join(folders.cache, "overview.json");
  const overview = createSignal(savedOverview(overviewFile, drafts.keys.get()));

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
  const stopSaving = overview.subscribe(() => {
    saving ??= setTimeout(save, SAVE_OVERVIEW_MS);
  });

  let live: LiveClient | null = null;
  let closed = false;
  // After the current turn of the event loop, so the first screen is drawn before the loading blocks it.
  const loading = new Promise<void>((resolve) => setImmediate(resolve))
    .then(() => Promise.all([import("./live.ts"), import("./local.ts")]))
    .then(([module, { t3Home }]) => {
      if (closed) throw new Error("The client is closed.");
      live = module.startLive({
        folders,
        home: t3Home(options.t3Home),
        overview,
        drafts,
        outbox,
        files,
      });
      return live;
    });
  let broken = "This client could not start. Install it again.";
  loading.catch((cause: unknown) => {
    if (closed) return;
    if (cause instanceof Error)
      broken = `This client could not start: ${cause.message.split("\n")[0]!}. Install it again.`;
    overview.set({ ...overview.get(), problem: broken });
  });
  const later = <A>(use: (client: LiveClient) => Promise<A>): Promise<A | Failure> =>
    loading.then(use, () => ({ ok: false, message: broken }));

  const lateModels = (
    environmentId: Parameters<T3Client["modelsFor"]>[0],
    projectId: Parameters<T3Client["modelsFor"]>[1],
  ): Signal<ReadonlyArray<ModelChoice>> => {
    const choices = createSignal<ReadonlyArray<ModelChoice>>([]);
    void loading.then(
      (client) => {
        const source = client.modelsFor(environmentId, projectId);
        source.subscribe(() => choices.set(source.get()));
        choices.set(source.get());
      },
      () => {},
    );
    return choices;
  };

  return {
    ...lateAreas({ loading, live: () => live, broken: () => broken }),
    loadOlder: () => later((client) => client.loadOlder()),
    commits: (ref, base) => later((client) => client.commits(ref, base)),
    branches: (environmentId, projectId, query) =>
      later((client) => client.branches(environmentId, projectId, query)),
    scratch: (environmentId) => later((client) => client.scratch(environmentId)),
    overview,
    open: (ref) =>
      live?.open(ref) ??
      lateThread({
        ref,
        row: overview
          .get()
          .threads.find((row) => row.key === `${ref.environmentId}:${ref.threadId}`),
        draft: drafts.open(`${ref.environmentId}:${ref.threadId}`),
        loading,
      }),
    modelsFor: (environmentId, projectId) =>
      live?.modelsFor(environmentId, projectId) ?? lateModels(environmentId, projectId),
    settle: (ref, settled) => later((client) => client.settle(ref, settled)),
    snooze: (ref, time) => later((client) => client.snooze(ref, time)),
    markUnread: (ref) => later((client) => client.markUnread(ref)),
    rename: (ref, title) => later((client) => client.rename(ref, title)),
    newDraft: (environmentId, projectId) => drafts.open(`new:${environmentId}:${projectId}`),
    startThread: (input) => later((client) => client.startThread(input)),
    connectLocal: () => later((client) => client.connectLocal()),
    signInLocal: () => later((client) => client.signInLocal()),
    pair: (url) => later((client) => client.pair(url)),
    retry: (environmentId) => {
      void loading.then(
        (client) => client.retry(environmentId),
        () => {},
      );
    },
    forget: (environmentId) => later((client) => client.forget(environmentId)),
    close: async () => {
      if (closed) return;
      closed = true;
      stopSaving();
      drafts.flush();
      if (live !== null) save();
      else if (saving !== null) clearTimeout(saving);
      await live?.close();
      store.close();
    },
  };
}
