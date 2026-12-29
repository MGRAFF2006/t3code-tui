/** A thread opened before the connection part is loaded: shows what is known and hands over once it is. */
import type { LiveClient } from "./live.ts";
import { createSignal } from "./signal.ts";
import type { ModelChoice, OpenThread, ThreadHandle, ThreadRef, ThreadRow } from "./types.ts";

export function lateThread(input: {
  readonly ref: ThreadRef;
  readonly row: ThreadRow | undefined;
  readonly draft: ThreadHandle["draft"];
  readonly loading: Promise<LiveClient>;
}): ThreadHandle {
  const { ref, row, draft, loading } = input;
  const state = createSignal<OpenThread>({
    ref,
    title: row?.title ?? "",
    freshness: "cached",
    loading: true,
    problem: null,
    feed: [],
    hasEarlier: false,
    loadingEarlier: false,
    upTo: 0,
    seenAt: null,
    runningSince: row?.runningSince ?? null,
    tasks: [],
    changes: [],
    running: row?.status === "working",
    requests: [],
    queued: [],
    queuePaused: false,
    unconfirmed: [],
    deliveries: ["send"],
    settings: {
      model: { instanceId: "", model: "" } as unknown as OpenThread["settings"]["model"],
      modelLabel: "",
      runtimeMode: "full-access",
      interactionMode: "default",
    },
    contextUsedPercent: null,
  });
  const models = createSignal<ReadonlyArray<ModelChoice>>([]);
  let handle: ThreadHandle | null = null;
  let closed = false;
  const ready = loading.then((client) => {
    const opened = client.open(ref);
    handle = opened;
    opened.subscribe(() => state.set(opened.get()));
    opened.models.subscribe(() => models.set(opened.models.get()));
    state.set(opened.get());
    models.set(opened.models.get());
    if (closed) opened.close();
    return opened;
  });
  ready.catch(() =>
    state.set({ ...state.get(), loading: false, problem: "This thread could not be loaded." }),
  );
  const late = <A>(use: (opened: ThreadHandle) => Promise<A>) =>
    ready.then(use, () => ({ ok: false as const, message: "This thread could not be loaded." }));
  return {
    get: state.get,
    subscribe: state.subscribe,
    draft,
    models,
    // Nothing live is drawn before the handle exists, so there is nothing to have seen.
    seen: (upTo) => handle?.seen(upTo),
    hidden: () => handle?.hidden(),
    releaseEarlier: () => handle?.releaseEarlier(),
    groupTime: (id) => handle?.groupTime(id) ?? null,
    toggleGroup: (id) => handle?.toggleGroup(id),
    detail: (id) =>
      ready.then(
        (opened) => opened.detail(id),
        () => null,
      ),
    loadEarlier: () => late((opened) => opened.loadEarlier()),
    send: (text, delivery) => late((opened) => opened.send(text, delivery)),
    redirect: (text, shown) => late((opened) => opened.redirect(text, shown)),
    retryUnconfirmed: (id) => late((opened) => opened.retryUnconfirmed(id)),
    discardUnconfirmed: (id) => late((opened) => opened.discardUnconfirmed(id)),
    interrupt: () => late((opened) => opened.interrupt()),
    decide: (id, decision) => late((opened) => opened.decide(id, decision)),
    answer: (id, answers) => late((opened) => opened.answer(id, answers)),
    dismiss: (id) => late((opened) => opened.dismiss(id)),
    editQueued: (id, text) => late((opened) => opened.editQueued(id, text)),
    cancelQueued: (id) => late((opened) => opened.cancelQueued(id)),
    sendQueuedNow: (id) => late((opened) => opened.sendQueuedNow(id)),
    moveQueued: (id, before) => late((opened) => opened.moveQueued(id, before)),
    resumeQueue: () => late((opened) => opened.resumeQueue()),
    setModel: (selection) => late((opened) => opened.setModel(selection)),
    setRuntimeMode: (mode) => late((opened) => opened.setRuntimeMode(mode)),
    setInteractionMode: (mode) => late((opened) => opened.setInteractionMode(mode)),
    reveal: (id) => late((opened) => opened.reveal(id)),
    canRewind: (id) => handle?.canRewind(id) ?? null,
    rewind: (id, options) => late((opened) => opened.rewind(id, options)),
    implementPlan: (id, where) => late((opened) => opened.implementPlan(id, where)),
    webUrl: () => handle?.webUrl() ?? null,
    close: () => {
      closed = true;
      handle?.close();
    },
  };
}
