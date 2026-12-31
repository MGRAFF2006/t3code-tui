/**
 * The client as the interface sees it. This file and what it imports stay small: they run before the first screen, on
 * the thread of the keyboard. Everything that knows T3 runs in the worker, `live.ts`.
 */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers, effecttsgo/global-date, effecttsgo/crypto-random-uuid -- runs before the Effect runtime exists
import * as NodePath from "node:path";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { messageFrom, openThread, passedOn, storedAnswer, watchedAreas } from "./boxes.ts";
import { createDrafts, newThreadDraft } from "./drafts.ts";
import { wordsOfHalf } from "./areas/asks/half-answered.ts";
import { createLines } from "./areas/lines/live.ts";
import { webPageOf } from "./web-page.ts";
import { machineBoxes } from "./machine-boxes.ts";
import { forgeAreas } from "./forge-boxes.ts";
import { voiceArea } from "./voice-boxes.ts";
import { createProjectOrder } from "./project-order.ts";
import { draftUploads } from "./draft-uploads.ts";
import { clientFolders, copyFiles, dropFiles, readText, thisClient, writeText } from "./files.ts";
import { createSignal } from "./signal.ts";
import { plainly, withoutSecrets } from "./secrets.ts";
import { openStore, PATIENCE_MS } from "./store.ts";
import type { Overview, T3Client, ThreadRow } from "./types.ts";
import { createBridge, type StartWorker } from "./worker/bridge.ts";
import { refusedStarts } from "./outbox.ts";

export interface ClientOptions {
  /** Keeps every file of this client under one folder instead of the usual places. */
  readonly folder?: string;
  /** The T3 home of this machine's server. `~/.t3` or `T3CODE_HOME` when left out. */
  readonly t3Home?: string;
  /** Another way to start the worker, for tests. */
  readonly startWorker?: StartWorker;
}

const SAVE_OVERVIEW_MS = 2_000;
/** It holds every thread and is only for the first picture of the next start. While agents work it changes all the time. */
const SAVE_AGAIN_MS = 60_000;
/** How long the sentence about a restarted worker stays after everything is back. */
const RESTARTED_MS = 5_000;
/** Of a draft that is named by what it says. */
const TITLE_LENGTH = 60;
const OVERVIEW_VERSION = 6;
const EMPTY: Overview = {
  problem: null,
  freshness: "cached",
  hosts: [],
  projects: [],
  threads: [],
};

function savedOverview(path: string, drafts: ReadonlySet<string>): Overview {
  try {
    const {
      version,
      savedAt = null,
      overview,
    } = JSON.parse(readText(path) ?? "{}") as {
      version?: number;
      savedAt?: number;
      overview?: Overview;
    };
    if (version !== OVERVIEW_VERSION || overview === undefined) return EMPTY;
    return {
      problem: null,
      freshness: "cached",
      hosts: overview.hosts.map((host) => ({
        ...host,
        phase: "connecting",
        problem: null,
        notice: null,
        rights: null,
        retryAt: null,
        lastContact: host.phase === "connected" ? savedAt : host.lastContact,
      })),
      projects: overview.projects,
      threads: overview.threads.map((row) => ({
        ...row,
        hasDraft: drafts.has(row.key),
        terminalRunning: false,
        // Written by a version that did not know these yet.
        cutOff: row.cutOff ?? false,
        createdAt: row.createdAt ?? 0,
        pullRequest: row.pullRequest ?? null,
        unsent: row.unsent ?? false,
      })),
    };
  } catch {
    return EMPTY;
  }
}

/** Only what the program was doing, no message: that could hold an address with a token. */
const crashText = (cause: unknown) =>
  cause instanceof Error
    ? `${new Date().toISOString()} ${plainly(withoutSecrets(cause.name)).replaceAll("\n", " ")}\n${plainly(
        withoutSecrets(
          (cause.stack ?? "")
            .split("\n")
            .filter((line) => line.trimStart().startsWith("at "))
            .join("\n"),
        ),
      )}\n`
    : `${new Date().toISOString()} no reason given\n`;

export function createClient(options: ClientOptions = {}): T3Client {
  const folders = clientFolders(options.folder);
  const store = openStore(folders.state, thisClient, PATIENCE_MS);
  const drafts = createDrafts(store, {
    add: (source) => bridge.call("attach", [source]),
    drop: dropFiles(folders.state),
    copy: copyFiles(folders.state),
    ...draftUploads(() => bridge),
  });
  const refused = refusedStarts(store);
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

  const order = createProjectOrder(NodePath.join(folders.state, "project-order.json"));
  let ordered: { readonly from: Overview["projects"]; readonly to: Overview["projects"] } | null =
    null;
  const sorted = (from: Overview["projects"]) => {
    if (ordered?.from !== from) ordered = { from, to: order.sorted(from) };
    return ordered.to;
  };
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
      projects: sorted(now.projects),
      problem: bridge.problem.get() ?? drafts.problem.get() ?? now.problem,
      threads: now.threads.map(withDraft),
    });
  };
  let closed = false;
  let showing = false;
  /** Drafts change inside calls of the interface. A listener that calls again from there would go round without end. */
  const showSoon = () => {
    if (showing) return;
    showing = true;
    queueMicrotask(() => {
      showing = false;
      if (!closed) show();
    });
  };
  const stops = [
    watched.subscribe(show),
    bridge.problem.subscribe(showSoon),
    drafts.problem.subscribe(showSoon),
    drafts.keys.subscribe(() => {
      // A mark is right or wrong for a row until the drafts change.
      rows = new WeakMap();
      showSoon();
    }),
  ];

  let saving: ReturnType<typeof setTimeout> | null = null;
  let savedAt = -Infinity;
  const save = () => {
    if (saving !== null) clearTimeout(saving);
    saving = null;
    savedAt = performance.now();
    try {
      writeText(
        overviewFile,
        JSON.stringify({
          version: OVERVIEW_VERSION,
          savedAt: Date.now(),
          overview: overview.get(),
        }),
      );
    } catch {
      // Only the next start is slower without it.
    }
  };
  stops.push(
    overview.subscribe(() => {
      saving ??= setTimeout(
        save,
        Math.max(SAVE_OVERVIEW_MS, savedAt + SAVE_AGAIN_MS - performance.now()),
      );
    }),
  );

  // Whatever ends the program, a signal or an error: what was typed last goes to the disk first.
  const leave = () => {
    drafts.leave();
    if (saving !== null) save();
  };
  process.once("exit", leave);
  return {
    ...watchedAreas(bridge),
    webPage: (environmentId, path) => webPageOf(overview.get(), environmentId, path),
    ...forgeAreas(bridge),
    ...voiceArea(bridge),
    ...machineBoxes(bridge),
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
    newDrafts: () =>
      drafts.ofNewThreads().map(({ key, ...draft }) => {
        const [, environmentId, ...project] = key.split(":");
        return {
          ...draft,
          environmentId: environmentId as EnvironmentId,
          projectId: project.join(":") as ProjectId,
        };
      }),
    copyFiles: copyFiles(folders.state),
    startThread: (input) => {
      const { environmentId, projectId, text } = input;
      drafts.flush();
      const draft = drafts.open(newThreadDraft(environmentId, projectId));
      const message = {
        ...messageFrom(draft, text),
        ...(input.attachments && { attachments: input.attachments }),
      };
      const threadId = crypto.randomUUID() as ThreadId;
      return bridge
        .call<Awaited<ReturnType<T3Client["startThread"]>>>(
          "startThread",
          [{ ...input, ...message, threadId }],
          {
            id: message.id,
            stored: { ...storedAnswer(message.id, "send"), ref: { environmentId, threadId } },
          },
        )
        .then((answer) =>
          answer.ok || refused.find(environmentId, threadId).length === 0
            ? answer
            : { ...answer, listed: { environmentId, threadId } },
        );
    },
    takeBackStarts: (refs, into) =>
      drafts.takeStarts(refs, into && newThreadDraft(into.environmentId, into.projectId)),
    ...passedOn(bridge),
    ...createLines(drafts),
    stash: drafts.stash,
    stashDraft: drafts.stashDraft,
    stashOthers: drafts.stashOthers,
    unstash: drafts.unstash,
    dropStash: async (id) => drafts.dropStash(id),
    draftsOf: (environmentId) => {
      const found = drafts.of(environmentId);
      const titles = new Map(overview.get().threads.map(({ key, title }) => [key, title]));
      return {
        count: found.length,
        titles: found.map(
          ({ key, text }) =>
            titles.get(key) ??
            ((key.startsWith("form:") ? wordsOfHalf(text) : text)
              .trim()
              .split("\n", 1)[0]!
              .slice(0, TITLE_LENGTH)
              .trim() ||
              "Files without a text"),
        ),
      };
    },
    moveProject: async (environmentId, projectId, before) => {
      try {
        order.move(overview.get().projects, environmentId, projectId, before);
      } catch {
        return { ok: false, message: "The order could not be saved. Check the free disk space." };
      }
      ordered = null;
      showSoon();
      return { ok: true };
    },
    retry: (environmentId) => void bridge.call("retry", [environmentId]),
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
      // The worker may still store a message, whose draft then must not be kept as well.
      await bridge.close();
      drafts.leave();
      process.off("exit", leave);
      store.close();
    },
  };
}
