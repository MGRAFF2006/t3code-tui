/** A T3Client without a server: fixed data, no clock, no network. Screens and their tests run on it. */
// oxlint-disable effecttsgo/global-timers -- a plain fake outside any Effect runtime
import {
  type EnvironmentId,
  type RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  type FakeEntry,
  FAKE_NOW,
  fakeEntries,
  fakeHosts,
  fakeModels,
  fakeProjects,
  STREAM_TEXT,
} from "./fake-data.ts";
import { FakeThread } from "./fake-thread.ts";
import { createFeed } from "./feed.ts";
import { createSignal } from "./signal.ts";
import type {
  Delivery,
  Host,
  OpenThread,
  Overview,
  Result,
  SendResult,
  T3Client,
  ThreadHandle,
  ThreadRef,
  ThreadRow,
  UnconfirmedMessage,
} from "./types.ts";
import { threadControls } from "./view.ts";

export { FAKE_NOW, fakeModels } from "./fake-data.ts";

export interface FakeControls {
  /** Every working thread gets one more word group. After the last one the turn ends. */
  readonly step: () => void;
  /** Steps on a timer until the returned function is called. */
  readonly play: (everyMs: number) => () => void;
  readonly disconnect: (environmentId: EnvironmentId) => void;
  readonly reconnect: (environmentId: EnvironmentId) => void;
  /** Replaces the cached overview with a live one, for `createFakeClient({ cached: true })`. */
  readonly goLive: () => void;
  /** The server refuses the next message with this sentence. */
  readonly refuseNext: (message: string) => void;
}

export interface FakeClient extends T3Client {
  readonly fake: FakeControls;
}

interface Pending extends UnconfirmedMessage {
  readonly delivery: Delivery;
}

interface Entry extends FakeEntry {
  readonly changed: Set<() => void>;
  readonly draft: ReturnType<typeof createSignal<string>>;
  pending: ReadonlyArray<Pending>;
  streamed: number;
  readonly seenAt: number | null;
}

const ok: Result = { ok: true };
const fail = (message: string) => ({ ok: false as const, message });
const CHUNKS = STREAM_TEXT.match(/(?:\S+\s*){1,4}/gu) ?? [];
const isStreaming = (entry: Entry) =>
  entry.thread.projection.turnItems.some(
    (item) => item.type === "assistant_message" && item.streaming,
  );
const SECTIONS = ["pinned", "active", "snoozed", "settled"];
const section = (row: ThreadRow) =>
  SECTIONS.indexOf(row.shelf === "active" ? (row.pinned ? "pinned" : "active") : row.shelf);

export function createFakeClient(options: { readonly cached?: boolean } = {}): FakeClient {
  const entries = new Map<string, Entry>();
  const adopt = (entry: FakeEntry): Entry => {
    const adopted: Entry = Object.assign(entry, {
      changed: new Set<() => void>(),
      draft: createSignal(""),
      pending: [],
      streamed: 0,
      // An unread thread was last seen right after its first message.
      seenAt: entry.row.unread
        ? (entry.thread.projection.turnItems[0]?.updatedAt.epochMilliseconds ?? null)
        : entry.thread.now,
    });
    entries.set(entry.row.key, adopted);
    return adopted;
  };
  for (const entry of fakeEntries()) adopt(entry);

  let hosts: ReadonlyArray<Host> = options.cached
    ? fakeHosts.map((host) => ({ ...host, phase: "connecting" as const, problem: null }))
    : fakeHosts;
  let freshness: Overview["freshness"] = options.cached ? "cached" : "live";
  let refusal: string | null = null;
  let sequence = 0;

  const rows = () =>
    [...entries.values()].map((entry) => entry.row).toSorted((a, b) => section(a) - section(b));
  const overview = createSignal<Overview>({
    problem: null,
    freshness,
    hosts,
    projects: Object.values(fakeProjects),
    threads: rows(),
  });
  const publish = () => overview.set({ ...overview.get(), freshness, hosts, threads: rows() });
  // The laptop is offline in the fixture, but its threads can still be tried out like live ones.
  const lost = new Set<EnvironmentId>();
  const offline = (entry: Entry) => lost.has(entry.row.ref.environmentId);

  const update = (entry: Entry, patch: Partial<ThreadRow> = {}) => {
    const { running, requests } = threadControls(entry.thread.projection);
    const request = requests[0];
    entry.row = {
      ...entry.row,
      updatedAt: entry.thread.now,
      status: request
        ? request.kind === "approval"
          ? "approval"
          : "input"
        : running
          ? "working"
          : entry.row.status === "failed"
            ? "failed"
            : "ready",
      runningSince: running ? (entry.row.runningSince ?? entry.thread.now) : null,
      hasDraft: entry.draft.get() !== "",
      ...patch,
    };
    for (const listener of entry.changed) listener();
    publish();
  };

  const deliver = (entry: Entry, id: string, text: string, delivery: Delivery): Delivery => {
    const { thread } = entry;
    thread.now = Math.max(thread.now, FAKE_NOW) + 1_000;
    const busy = thread.run !== undefined;
    if (busy && delivery === "queue") {
      thread.ask(text, { queued: true, messageId: id });
      update(entry);
      return "queue";
    }
    if (busy && delivery !== "restart") {
      thread.steer(text, id);
      const waits = threadControls(thread.projection).requests.length > 0;
      if (!waits && !isStreaming(entry)) thread.say("", { streaming: true });
      update(entry);
      return "steer";
    }
    if (busy) thread.finish("interrupted");
    entry.streamed = 0;
    thread.ask(text, { messageId: id }).say("", { streaming: true });
    update(entry, { status: "working", shelf: "active", snoozedUntil: null, unread: false });
    return busy ? "restart" : "send";
  };

  const attempt = (entry: Entry, message: Pending): SendResult => {
    const without = entry.pending.filter((item) => item.id !== message.id);
    if (offline(entry)) {
      entry.pending = [...without, { ...message, problem: null }];
      update(entry);
      return { ok: true, id: message.id, state: "waiting", delivery: message.delivery };
    }
    if (refusal !== null) {
      const problem = refusal;
      refusal = null;
      entry.pending = [...without, { ...message, problem }];
      update(entry);
      return fail(problem);
    }
    entry.pending = without;
    const delivery = deliver(entry, message.id, message.text, message.delivery);
    return { ok: true, id: message.id, state: "delivered", delivery };
  };

  const step = () => {
    for (const entry of entries.values()) {
      if (!entry.thread.run || offline(entry)) continue;
      if (!isStreaming(entry)) continue;
      const chunk = CHUNKS[entry.streamed] ?? "";
      entry.streamed += 1;
      const last = entry.streamed >= CHUNKS.length;
      entry.thread.now += 250;
      entry.thread.stream(chunk, last);
      if (last) {
        entry.thread.finish();
        entry.streamed = 0;
        if (entry.thread.run) entry.thread.say("", { streaming: true });
        update(entry, entry.thread.run ? {} : { unread: true, terminalRunning: false });
      } else for (const listener of entry.changed) listener();
    }
  };

  const open = (ref: ThreadRef): ThreadHandle => {
    const entry = entries.get(`${ref.environmentId}:${ref.threadId}`);
    if (!entry) throw new Error(`The fake has no thread ${ref.threadId}.`);
    return openEntry(entry);
  };

  const openEntry = (entry: Entry): ThreadHandle => {
    const { thread } = entry;
    const feed = createFeed();
    const read = (): OpenThread => {
      const { interruptibleRunId: _run, ...controls } = threadControls(thread.projection);
      const { visibleTurnItems } = thread.projection;
      const selection = thread.projection.thread.modelSelection;
      return {
        ref: entry.row.ref,
        title: entry.row.title,
        freshness: offline(entry) ? "cached" : freshness,
        loading: false,
        problem: null,
        feed: feed.build({
          projection:
            entry.earlier === 0
              ? thread.projection
              : { ...thread.projection, visibleTurnItems: visibleTurnItems.slice(entry.earlier) },
          hasEarlier: entry.earlier > 0,
        }),
        hasEarlier: entry.earlier > 0,
        loadingEarlier: false,
        seenAt: entry.seenAt,
        ...controls,
        tasks: thread.tasks,
        changes: thread.changes,
        // The fake has no provider session, so T3's rules cannot tell what it could steer.
        deliveries: controls.running ? ["send", "steer", "queue", "restart"] : ["send"],
        unconfirmed: entry.pending.map(({ id, text, problem }) => ({ id, text, problem })),
        settings: {
          model: selection,
          modelLabel:
            fakeModels.find((choice) => choice.selection.model === selection.model)?.label ??
            selection.model,
          runtimeMode: thread.projection.thread.runtimeMode,
          interactionMode: thread.projection.thread.interactionMode,
        },
        contextUsedPercent: Math.min(94, 8 + visibleTurnItems.length),
      };
    };
    const state = createSignal(read());
    const refresh = () => state.set(read());
    entry.changed.add(refresh);

    const guarded = (action: () => void): Promise<Result> => {
      if (offline(entry)) return Promise.resolve(fail(`${entry.row.hostLabel} is not connected.`));
      action();
      update(entry);
      return Promise.resolve(ok);
    };
    const respond = (id: RuntimeRequestId, reply: string) =>
      guarded(() => {
        thread.resolve(id);
        entry.streamed = 0;
        if (threadControls(thread.projection).requests.length === 0)
          thread.say(reply).say("", { streaming: true });
      });
    const configure = (patch: Parameters<FakeThread["configure"]>[0]) =>
      guarded(() => thread.configure(patch));

    return {
      get: state.get,
      subscribe: state.subscribe,
      setVisible: (visible) => {
        if (visible && (entry.row.unread || entry.row.woke || entry.row.status === "failed"))
          update(entry, {
            unread: false,
            woke: false,
            ...(entry.row.status === "failed" ? { status: "ready" } : {}),
          });
      },
      toggleGroup: (id) => {
        feed.toggle(id);
        refresh();
      },
      loadEarlier: () => {
        entry.earlier = Math.max(0, entry.earlier - 40);
        refresh();
        return Promise.resolve(ok);
      },
      detail: (activityId) => {
        for (const row of state.get().feed) {
          if (row.type !== "activity-group") continue;
          const activity = row.activities.find((item) => item.id === activityId);
          if (activity) return Promise.resolve(activity.getFullDetail());
        }
        return Promise.resolve(null);
      },
      send: (text, delivery) => {
        if (text.trim() === "") return Promise.resolve(fail("Write a message first."));
        sequence += 1;
        if (entry.draft.get() === text) entry.draft.set("");
        return Promise.resolve(
          attempt(entry, { id: `fake-message-${sequence}`, text, delivery, problem: null }),
        );
      },
      groupTime: feed.groupTime,
      redirect: async (text) => {
        if (text.trim() === "") return fail("Write a message first.");
        if (offline(entry)) return fail(`${entry.row.hostLabel} is not connected.`);
        for (const request of threadControls(thread.projection).requests)
          if (request.kind === "approval") thread.resolve(request.id);
        sequence += 1;
        if (entry.draft.get() === text) entry.draft.set("");
        const id = `fake-message-${sequence}`;
        return { ok: true, id, state: "delivered", delivery: deliver(entry, id, text, "steer") };
      },
      retryUnconfirmed: (id) => {
        const message = entry.pending.find((item) => item.id === id);
        return Promise.resolve(
          message ? attempt(entry, message) : fail("This message is already sent."),
        );
      },
      discardUnconfirmed: (id) => {
        entry.pending = entry.pending.filter((item) => item.id !== id);
        update(entry);
        return Promise.resolve(ok);
      },
      interrupt: () => guarded(() => thread.finish("interrupted")),
      decide: (id, decision) =>
        respond(
          id,
          decision === "decline" || decision === "cancel"
            ? "Understood, I leave that out."
            : "The tests pass.",
        ),
      answer: (id, answers) =>
        respond(
          id,
          `Thanks. I use ${Object.values(answers)
            .map((answer) => answer.text || answer.selected.join(", "))
            .join(" and ")}.`,
        ),
      dismiss: (id) => respond(id, "I decide that myself then."),
      editQueued: (id, text) =>
        guarded(() => {
          const run = thread.projection.runs.find((item) => item.id === id);
          if (run) thread.setMessageText(run.userMessageId, text);
        }),
      cancelQueued: (id) =>
        guarded(() => thread.editQueue((runs) => runs.filter((run) => run.id !== id))),
      sendQueuedNow: (id) =>
        guarded(() => {
          const queued = thread.projection.runs.find((run) => run.id === id);
          if (!queued) return;
          if (!thread.run) {
            thread.startNext(id);
            thread.say("", { streaming: true });
            return;
          }
          const text = thread.projection.messages.find(
            (message) => message.id === queued.userMessageId,
          )?.text;
          thread.editQueue((runs) => runs.filter((run) => run.id !== id));
          thread.steer(text ?? "", queued.userMessageId);
        }),
      moveQueued: (id, before) =>
        guarded(() =>
          thread.editQueue((runs) => {
            const moved = runs.filter((run) => run.id === id);
            const rest = runs.filter((run) => run.id !== id);
            const index = rest.findIndex((run) => run.id === before);
            return index < 0 ? [...rest, ...moved] : rest.toSpliced(index, 0, ...moved);
          }),
        ),
      resumeQueue: () =>
        guarded(() => {
          thread.startNext();
          thread.say("", { streaming: true });
        }),
      models: createSignal(fakeModels),
      setModel: (modelSelection) => configure({ modelSelection }),
      setRuntimeMode: (runtimeMode) => configure({ runtimeMode }),
      setInteractionMode: (interactionMode) => configure({ interactionMode }),
      draft: {
        get: entry.draft.get,
        subscribe: entry.draft.subscribe,
        set: (text) => {
          const had = entry.draft.get() !== "";
          entry.draft.set(text);
          if (had !== (text !== "")) update(entry);
        },
      },
      close: () => void entry.changed.delete(refresh),
    };
  };

  const setHost = (environmentId: EnvironmentId, patch: Partial<Host>) => {
    hosts = hosts.map((host) =>
      host.environmentId === environmentId ? { ...host, ...patch } : host,
    );
    publish();
    for (const entry of entries.values())
      if (entry.row.ref.environmentId === environmentId)
        for (const listener of entry.changed) listener();
  };

  const reconnect = (environmentId: EnvironmentId) => {
    lost.delete(environmentId);
    setHost(environmentId, { phase: "connected", problem: null });
    for (const entry of entries.values())
      if (entry.row.ref.environmentId === environmentId)
        for (const message of entry.pending) if (message.problem === null) attempt(entry, message);
  };

  const organize = (ref: ThreadRef, patch: Partial<ThreadRow>): Promise<Result> => {
    const entry = entries.get(`${ref.environmentId}:${ref.threadId}`);
    if (!entry) return Promise.resolve(fail("This thread was deleted."));
    update(entry, patch);
    return Promise.resolve(ok);
  };

  return {
    overview,
    open,
    startThread: ({ environmentId, projectId, text, model, worktree }) => {
      const project = overview
        .get()
        .projects.find((item) => item.environmentId === environmentId && item.id === projectId);
      if (!project) return Promise.resolve(fail("This project is not on that machine."));
      sequence += 1;
      const threadId = ThreadId.make(`fake-thread-${sequence}`);
      const selection: ModelSelection = model ?? {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        model: "claude-opus-5-5",
      };
      const title = text.trim().split("\n")[0]!.slice(0, 60);
      const ref = { environmentId, threadId };
      const entry = adopt({
        thread: new FakeThread(threadId, projectId, title, selection, FAKE_NOW),
        earlier: 0,
        row: {
          ref,
          key: `${environmentId}:${threadId}`,
          title,
          projectTitle: project.title,
          hostLabel: hosts.find((host) => host.environmentId === environmentId)?.label ?? "",
          status: "working",
          planReady: false,
          unread: false,
          woke: false,
          pinned: false,
          shelf: "active",
          snoozedUntil: null,
          terminalRunning: false,
          hasDraft: false,
          branch: worktree ? "t3/new-work" : null,
          updatedAt: FAKE_NOW,
          runningSince: FAKE_NOW,
        },
      });
      const sent = attempt(entry, {
        id: `fake-message-${sequence}`,
        text,
        delivery: "send",
        problem: null,
      });
      return Promise.resolve(sent.ok ? { ...sent, ref } : sent);
    },
    settle: (ref, settled) => organize(ref, { shelf: settled ? "settled" : "active" }),
    snooze: (ref, time) =>
      organize(ref, { shelf: time === null ? "active" : "snoozed", snoozedUntil: time }),
    markUnread: (ref) => organize(ref, { unread: true }),
    rename: (ref, title) => organize(ref, { title }),
    modelsFor: () => createSignal(fakeModels),
    connectLocal: () => Promise.resolve(ok),
    pair: (url) =>
      Promise.resolve(
        URL.canParse(url) ? ok : fail("This is not a pairing link. Run `t3 pair` for a new one."),
      ),
    retry: reconnect,
    forget: (environmentId) => {
      hosts = hosts.filter((host) => host.environmentId !== environmentId);
      for (const [key, entry] of entries)
        if (entry.row.ref.environmentId === environmentId) entries.delete(key);
      overview.set({
        ...overview.get(),
        hosts,
        projects: overview.get().projects.filter((item) => item.environmentId !== environmentId),
        threads: rows(),
      });
      return Promise.resolve(ok);
    },
    close: () => Promise.resolve(),
    fake: {
      step,
      play: (everyMs) => {
        const timer = setInterval(step, everyMs);
        return () => clearInterval(timer);
      },
      disconnect: (environmentId) => {
        lost.add(environmentId);
        setHost(environmentId, {
          phase: "reconnecting",
          problem: "The connection dropped. T3 is trying again.",
        });
      },
      reconnect,
      goLive: () => {
        freshness = "live";
        hosts = fakeHosts;
        publish();
        for (const entry of entries.values()) for (const listener of entry.changed) listener();
      },
      refuseNext: (message) => {
        refusal = message;
      },
    },
  };
}
