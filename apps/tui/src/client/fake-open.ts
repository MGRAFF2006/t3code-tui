/** One open thread of the fake. */
import type { EnvironmentId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { answerFakeGuest } from "./areas/guests/fake.ts";
import { shareOf, waitingGuests } from "./areas/guests/view.ts";
import { fakeHistory } from "./areas/rewind/fake.ts";
import { fakePicture, fakeUploads, keepFakeBytes } from "./areas/attachments/fake.ts";
import { failedMessage } from "./areas/next/live.ts";
import { type FakeOffers, NO_OFFERS } from "./areas/links/fake.ts";
import type { Goal } from "./areas/next/types.ts";
import { cancelFakeSetup, startFakeSetup, stepFakeSetup } from "./areas/setup/fake.ts";
import type { Setup } from "./areas/setup/types.ts";
import type { LinkedIssue } from "./areas/issues/types.ts";
import type { LinkedPullRequest } from "./areas/pulls/types.ts";
import { type FakeEntry, FAKE_NOW, fakeModels, STREAM_TEXT } from "./fake-data.ts";
import { wrongChoice } from "./areas/asks/choice.ts";
import { fail, type Simulation } from "./fake-simulate.ts";
import type { FakeThread } from "./fake-thread.ts";
import { detailText } from "./detail.ts";
import { attachmentsOf, createEntries } from "./entries.ts";
import { isReference, WRONG } from "./areas/secrets/fake.ts";
import { createFeed } from "./feed.ts";
import { createSignal, type Source } from "./signal.ts";
import { standing } from "./areas/attachments/standing.ts";
import type {
  ChildRequest,
  Attachment,
  AttachmentSource,
  Delivery,
  Draft,
  Freshness,
  OpenThread,
  ParentThread,
  Result,
  SendResult,
  ThreadHandle,
  ThreadRow,
  ThreadRef,
  UnconfirmedState,
} from "./types.ts";
import { liveRunsOf, threadControls } from "./view.ts";

export interface Pending {
  readonly id: string;
  readonly text: string;
  readonly attachments: ReadonlyArray<Attachment>;
  readonly problem: string | null;
  readonly delivery: Delivery;
  readonly fresh?: boolean;
  readonly state?: UnconfirmedState;
}

export interface FakeDraft extends Draft {
  readonly clear: () => void;
  readonly put: (text: string, attachments: ReadonlyArray<Attachment>) => void;
}

export interface Entry extends FakeEntry {
  pullRequests?: ReadonlyArray<LinkedPullRequest>;
  issues?: ReadonlyArray<LinkedIssue>;
  mergeWaiting?: boolean;
  setup?: Setup | null;
  suggestedPrompt?: string | null;
  goal?: Goal | null;
  offers?: FakeOffers;
  /** Asked by agents whose thread the fake does not have. */
  childRequests?: ReadonlyArray<ChildRequest>;
  /** Set for a side chat. */
  parent?: ParentThread;
  readonly changed: Set<() => void>;
  readonly draft: FakeDraft;
  pending: ReadonlyArray<Pending>;
  streamed: number;
  readonly seenAt: number | null;
  /** Approvals whose details the server does not have yet. */
  readonly withoutDetails: Set<RuntimeRequestId>;
}

const EARLIER_PAGE = 40;
const NO_LINKS: ReadonlyArray<never> = [];
const ok: Result = { ok: true };
/** T3's words for a secret in a file. The value is not even kept here. */
const stored = (name: string) => ({
  ok: true as const,
  text: `${name.trim()} (saved in \`/home/mathis/.t3/userdata/secrets/files/${"0a1b2c3d".repeat(4)}\`; read it inside commands and never print it)`,
});
const CHUNKS = STREAM_TEXT.match(/(?:\S+\s*){1,4}/gu) ?? [];

export const isStreaming = (entry: Entry) =>
  entry.thread.projection.turnItems.some(
    (item) => item.type === "assistant_message" && item.streaming,
  );

let attachmentCount = 0;
export const fakeCopies = (files: ReadonlyArray<Attachment>): ReadonlyArray<Attachment> =>
  files.map((file) => {
    attachmentCount += 1;
    return { ...file, id: `fake-attachment-${attachmentCount}` };
  });
export function createFakeDraft(changed: () => void, simulation: Simulation): FakeDraft {
  const text = createSignal("");
  const attachments: Source<ReadonlyArray<Attachment>> = createSignal<ReadonlyArray<Attachment>>(
    [],
  );
  const { start, ...uploading } = fakeUploads(simulation);
  const attach = (source: AttachmentSource): Result => {
    const name = "path" in source ? (source.path.split("/").at(-1) ?? "file") : source.name;
    if (name.startsWith("missing")) return fail(`${name} was not found.`);
    const image = /\.(?:png|jpe?g|gif|webp)$/iu.exec(name);
    attachmentCount += 1;
    const id = `fake-attachment-${attachmentCount}`;
    if ("bytes" in source) keepFakeBytes(id, source.bytes);
    attachments.set([
      ...attachments.get(),
      {
        id,
        type: image ? "image" : "file",
        name,
        mimeType: image ? "image/png" : "application/octet-stream",
        pixels: image ? { width: 160, height: 100 } : null,
        sizeBytes: "bytes" in source ? source.bytes.length : 48_213,
      },
    ]);
    start(id);
    changed();
    return ok;
  };
  return {
    get: text.get,
    subscribe: text.subscribe,
    set: (next) => {
      const had = text.get() !== "";
      text.set(next);
      if (had !== (next !== "")) changed();
    },
    attachments: { get: attachments.get, subscribe: attachments.subscribe },
    ...uploading,
    attach: (source) => simulation.act("attach", null, () => attach(source)),
    detach: (id) => {
      attachments.set(attachments.get().filter((file) => file.id !== id));
      changed();
    },
    takeFiles: (from, ids) => {
      const moved = from.attachments.get().filter(({ id }) => ids.has(id));
      for (const { id } of moved) from.detach(id);
      attachments.set([...attachments.get(), ...moved]);
      for (const { id } of moved) start(id);
      changed();
    },
    putBack: (files) => {
      const here = new Set(attachments.get().map(({ id }) => id));
      const missing = fakeCopies(files.filter(({ id }) => !here.has(id)));
      attachments.set([...attachments.get(), ...missing]);
      for (const { id } of missing) start(id);
      changed();
    },
    stand: (places) => attachments.set(standing(attachments.get(), places)),
    takeOver: () => {},
    put: (next, files) => {
      text.set(next);
      attachments.set(files);
      for (const { id } of files) start(id);
      changed();
    },
    clear: () => {
      text.set("");
      attachments.set([]);
    },
  };
}

/** What threads of the fake share. */
export interface FakeWorld {
  readonly childRequests: (entry: Entry) => ReadonlyArray<ChildRequest>;
  readonly simulation: Simulation;
  readonly freshness: () => Freshness;
  readonly update: (entry: Entry, patch?: Partial<ThreadRow>) => void;
  readonly nextId: () => string;
  /** Pull requests and issues that can be linked, by address. */
  readonly links: () => {
    readonly linkPull: (reference: string) => LinkedPullRequest | null;
    readonly linkIssue: (url: string) => LinkedIssue | null;
  };
  /** Sends a plan's text to the thread, or to a new one in the same project. */
  readonly setups: () => "skip" | "show" | "fail";
  /** Adopts a new thread that begins with this conversation. */
  readonly fork: (entry: Entry, projection: FakeThread["projection"]) => ThreadRef;
  readonly mergeInto: (ref: ThreadRef) => boolean;
  readonly implement: (
    entry: Entry,
    text: string,
    here: boolean,
  ) => ReturnType<ThreadHandle["implementPlan"]>;
}

const offline = ({ simulation }: FakeWorld, entry: Entry) =>
  simulation.lost.has(entry.row.ref.environmentId);

function deliver(world: FakeWorld, entry: Entry, message: Pending): Delivery {
  const { thread } = entry;
  const { id, text, attachments, fresh = false } = message;
  thread.now = Math.max(thread.now, FAKE_NOW) + 1_000;
  entry.mergeWaiting = false;
  entry.suggestedPrompt = null;
  const busy = thread.run !== undefined;
  const delivery = busy && fresh ? "queue" : message.delivery;
  if (busy && delivery === "queue") {
    thread.ask(text, { queued: true, messageId: id, attachments, fresh });
    world.update(entry);
    return "queue";
  }
  if (busy && delivery !== "restart") {
    thread.steer(text, id, attachments);
    const waits = threadControls(thread.projection).requests.length > 0;
    if (!waits && !isStreaming(entry)) thread.say("", { streaming: true });
    world.update(entry);
    return "steer";
  }
  if (busy) thread.finish("interrupted");
  entry.streamed = 0;
  thread.ask(text, { messageId: id, attachments, fresh });
  if (/\b(?:picture|screenshot|Bild)\b/iu.test(text)) thread.read("docs/board.png");
  thread.say("", { streaming: true });
  world.update(entry, { status: "working", shelf: "active", snoozedUntil: null, unread: false });
  return busy ? "restart" : "send";
}

/** Shows the message as unconfirmed at once, then delivers it, keeps it for later or has it refused. */
export async function sendFake(
  world: FakeWorld,
  entry: Entry,
  message: Pending,
): Promise<SendResult> {
  const without = () => entry.pending.filter((item) => item.id !== message.id);
  const show = (state: UnconfirmedState) => {
    entry.pending = [...without(), { ...message, problem: null, state }];
    world.update(entry);
  };
  show(offline(world, entry) ? "waiting" : "sending");
  const { id, delivery } = message;
  if (offline(world, entry)) return { ok: true, id, state: "waiting", delivery };
  const sent = await world.simulation.act("send", null, () => null);
  // The machine was lost while the message was on its way.
  if (offline(world, entry)) {
    show("uncertain");
    return { ok: true, id, state: "waiting", delivery };
  }
  if (sent !== null) {
    entry.pending = [...without(), { ...message, problem: sent.message }];
    world.update(entry);
    return sent;
  }
  entry.pending = without();
  return { ok: true, id, state: "delivered", delivery: deliver(world, entry, message) };
}

/** One more word group for a thread that works. The last one ends the turn. */
export function stepFake(world: FakeWorld, entry: Entry): void {
  if (entry.setup) {
    if (offline(world, entry) || entry.setup.state !== "running") return;
    entry.thread.now += 1_500;
    entry.setup = stepFakeSetup(entry.setup, entry.thread.now, world.setups() === "fail");
    world.update(entry);
    return;
  }
  if (!entry.thread.run || offline(world, entry) || !isStreaming(entry)) return;
  const chunk = CHUNKS[entry.streamed] ?? "";
  entry.streamed += 1;
  const last = entry.streamed >= CHUNKS.length;
  entry.thread.now += 250;
  entry.thread.stream(chunk, last);
  if (!last) {
    for (const listener of entry.changed) listener();
    return;
  }
  if (entry.thread.projection.thread.interactionMode === "plan")
    entry.thread.plan("# Plan\n\n1. Read what is there\n2. Change it\n3. Run the tests");
  entry.thread.finish();
  entry.streamed = 0;
  if (entry.thread.run) entry.thread.say("", { streaming: true });
  world.update(entry, entry.thread.run ? {} : { unread: true, terminalRunning: false });
}

/** What was typed into a queued message outlives its page. */
const queuedBoxes = new WeakMap<Entry, Map<string, FakeDraft>>();

const leftBoxes = new Map<string, FakeDraft>();
const answerBoxes = new WeakMap<object, Map<string, FakeDraft>>();

export function openFake(world: FakeWorld, entry: Entry): ThreadHandle {
  const { thread, draft } = entry;
  const { simulation } = world;
  const { environmentId } = entry.row.ref;
  const feed = createFeed();
  const entries = createEntries(environmentId, 0, () => {
    for (const listener of entry.changed) listener();
  });
  const boxes = answerBoxes.get(entry) ?? new Map<string, FakeDraft>();
  answerBoxes.set(entry, boxes);
  const boxOf = (key: string) => {
    const box = boxes.get(key) ?? createFakeDraft(() => {}, simulation);
    boxes.set(key, box);
    return box;
  };
  const waiting = queuedBoxes.get(entry) ?? new Map<string, FakeDraft>();
  queuedBoxes.set(entry, waiting);
  let earlier = entry.earlier;
  let loadingEarlier = false;
  const requests = () =>
    threadControls(thread.projection).requests.map((request) =>
      request.kind === "approval" && entry.withoutDetails.has(request.id)
        ? {
            ...request,
            loading: true,
            title: "The agent asks for something. Details are still loading.",
            detail: null,
            reason: null,
            decisions: request.decisions.filter((decision) => decision.id === "decline"),
          }
        : request,
    );
  const read = (): OpenThread => {
    const {
      interruptibleRunId: _run,
      resumableRunId: _resumable,
      queued,
      tasks: _tasks,
      changes: _changes,
      ...controls
    } = threadControls(thread.projection);
    const { visibleTurnItems } = thread.projection;
    const selection = thread.projection.thread.modelSelection;
    const live = !offline(world, entry) && world.freshness() === "live";
    return {
      ref: entry.row.ref,
      title: entry.row.title,
      freshness: live ? "live" : "cached",
      loading: false,
      problem: null,
      entries: entries.build({
        rows: feed.build({
          projection:
            earlier === 0
              ? thread.projection
              : { ...thread.projection, visibleTurnItems: visibleTurnItems.slice(earlier) },
          hasEarlier: earlier > 0,
        }),
        groupTime: feed.groupTime,
        liveRuns: liveRunsOf(thread.projection),
        setup: entry.setup
          ? { runId: thread.projection.runs.at(-1)?.id ?? null, setup: entry.setup }
          : null,
        answers: new Map(thread.projection.runtimeRequests.map((request) => [request.id, request])),
        tasks: thread.tasks,
        changes: thread.changes,
        queued,
        unconfirmed: entry.pending.map((message) => ({
          ...message,
          state: message.problem !== null ? "refused" : (message.state ?? "waiting"),
          createdAt: thread.now,
        })),
      }),
      hasEarlier: earlier > 0,
      loadingEarlier,
      upTo: live ? thread.now : 0,
      seenAt: entry.seenAt,
      ...controls,
      requests: requests(),
      childRequests: world.childRequests(entry),
      guests: waitingGuests(thread.projection.thread),
      share: shareOf(thread.projection.thread),
      // The fake has no provider session, so T3's rules cannot tell what it could steer.
      canStartFresh: thread.projection.messages.length > 0,
      freshStarts: thread.projection.runs.flatMap(({ freshContext, userMessageId }) =>
        freshContext === true ? [userMessageId] : [],
      ),
      deliveries: controls.running ? ["send", "steer", "queue", "restart"] : ["send"],
      settings: {
        model: selection,
        modelLabel:
          fakeModels.find((choice) => choice.selection.model === selection.model)?.label ??
          selection.model,
        runtimeMode: thread.projection.thread.runtimeMode,
        interactionMode: thread.projection.thread.interactionMode,
      },
      contextUsedPercent: Math.min(94, 8 + visibleTurnItems.length),
      background: [],
      pullRequests: entry.pullRequests ?? NO_LINKS,
      issues: entry.issues ?? NO_LINKS,
      parent: entry.parent ?? null,
      setup: entry.setup ?? null,
      canRetryTurn: failedMessage(thread.projection) !== null && !controls.running,
      suggestedPrompt: controls.running ? null : (entry.suggestedPrompt ?? null),
      goal: entry.goal ?? null,
      ...(entry.offers ?? NO_OFFERS),
      mergeTarget:
        !controls.running && thread.projection.runs.length > 0 ? entry.row.forkedFrom : null,
      mergeWaiting: entry.mergeWaiting === true,
      webUrl: `http://127.0.0.1:3773/${environmentId}/${entry.row.ref.threadId}`,
    };
  };
  const state = createSignal(read());
  const refresh = () => state.set(read());
  entry.changed.add(refresh);

  const act = (action: string, work: () => Result | void): Promise<Result> =>
    simulation.act(action, environmentId as EnvironmentId, () => {
      const result = work() ?? ok;
      if (result.ok) world.update(entry);
      return result;
    });
  const respond = (
    id: RuntimeRequestId,
    reply: string,
    decision?: Parameters<FakeThread["resolve"]>[1],
  ) => {
    thread.resolve(id, decision);
    entry.streamed = 0;
    if (threadControls(thread.projection).requests.length === 0)
      thread.say(reply).say("", { streaming: true });
  };
  const configure = (action: string, patch: Parameters<FakeThread["configure"]>[0]) =>
    act(action, () => void thread.configure(patch));
  const message = (text: string, delivery: Delivery, fresh = false): Pending => {
    const attachments = draft.get() === text ? draft.attachments.get() : [];
    if (draft.get() === text) draft.clear();
    return { id: world.nextId(), text, attachments, delivery, fresh, problem: null };
  };

  return {
    get: state.get,
    subscribe: state.subscribe,
    seen: (upTo) => {
      const { unread, woke, status } = entry.row;
      if (upTo >= thread.now && (unread || woke || status === "failed"))
        world.update(entry, {
          unread: false,
          woke: false,
          ...(status === "failed" ? { status: "ready" } : {}),
        });
    },
    hidden: () => {},
    foldUpdates: (on) => {
      feed.foldUpdates(on);
      refresh();
    },
    toggle: (key) => {
      const fold = entries.foldOf(key);
      if (fold !== null) feed.toggle(fold);
      refresh();
    },
    loadEarlier: async () => {
      if (earlier === 0) return ok;
      loadingEarlier = true;
      refresh();
      const loaded = await simulation.act("loadEarlier", environmentId, () => {
        earlier = Math.max(0, earlier - EARLIER_PAGE);
        return ok;
      });
      loadingEarlier = false;
      refresh();
      return loaded;
    },
    images: (key) =>
      simulation.act("images", environmentId, () => {
        const item = entries.activityOf(key)?.projectedItem.item;
        const path = item?.type === "dynamic_tool" ? item.viewedImagePath : undefined;
        return {
          ok: true as const,
          images: path ? [{ name: path.split("/").at(-1)!, bytes: fakePicture() }] : [],
        };
      }),
    detail: async (key) => {
      const found = await simulation.act("detail", environmentId, () => {
        const activity = entries.activityOf(key);
        return activity && detailText(activity, activity.projectedItem.item);
      });
      return typeof found === "string" ? found : null;
    },
    proposedChange: () =>
      simulation.act("proposedChange", environmentId, () => ({ ok: true as const, patch: null })),
    send: async (text, delivery, { fresh } = { fresh: false }) =>
      text.trim() === "" && draft.attachments.get().length === 0
        ? fail("Write a message first.")
        : sendFake(world, entry, message(text, delivery, fresh)),
    redirect: async (text, shown) => {
      if (text.trim() === "") return fail("Write a message first.");
      const declined = await simulation.act("redirect", environmentId, () => {
        const open = requests().filter((request) => request.kind === "approval");
        if (open.some((request) => !shown.includes(request.id)))
          return fail("Another approval is waiting. Read it first, then send again.");
        for (const request of open) thread.resolve(request.id, "decline");
        return ok;
      });
      return declined.ok ? sendFake(world, entry, message(text, "steer")) : declined;
    },
    retryUnconfirmed: async (id) => {
      const waiting = entry.pending.find((item) => item.id === id);
      return waiting ? sendFake(world, entry, waiting) : fail("This message is already sent.");
    },
    discardUnconfirmed: async (id) => {
      if (!entry.pending.some((item) => item.id === id))
        return fail("This message is already sent.");
      entry.pending = entry.pending.filter((item) => item.id !== id);
      world.update(entry);
      return ok;
    },
    interrupt: () =>
      act("interrupt", () =>
        thread.run ? void thread.finish("interrupted") : fail("Nothing is running in this thread."),
      ),
    decide: (id, decision) =>
      act("decide", () => {
        const refused = decision === "decline" || decision === "cancel";
        if (!refused && entry.withoutDetails.has(id))
          return fail("What the agent wants to do is still loading. You can only decline it now.");
        respond(id, refused ? "Understood, I leave that out." : "The tests pass.", decision);
      }),
    answer: (id, answers) =>
      act("answer", () => {
        const request = requests().find((each) => each.id === id);
        const wrong = request?.kind === "question" ? wrongChoice(request.questions, answers) : null;
        if (wrong !== null) return fail(wrong);
        const given = Object.values(answers).map(
          (answer) => answer.text || answer.selected.join(", "),
        );
        if (given.length === 0 || given.some((answer) => answer === ""))
          return fail("Answer every question first.");
        respond(id, `Thanks. I use ${given.join(" and ")}.`);
      }),
    dismiss: (id) => act("dismiss", () => respond(id, "I decide that myself then.")),
    answerBox: (request, question) => boxOf(`${request}:${question}`),
    formBox: () => boxOf("form"),
    queuedBox: (id) => {
      const box = waiting.get(id) ?? createFakeDraft(() => {}, simulation);
      waiting.set(id, box);
      return box;
    },
    editsLeft: () => [...waiting].flatMap(([id, box]) => (box.get() === "" ? [] : [id])),
    leaveEdit: (id) => {
      const box = waiting.get(id);
      if (!box) return;
      const left = createFakeDraft(() => {}, simulation);
      left.put(box.get(), box.attachments.get());
      leftBoxes.set(id, left);
      box.put("", []);
    },
    bringEdit: (id) => {
      const box = leftBoxes.get(id);
      if (!box) return;
      leftBoxes.delete(id);
      waiting.set(id, box);
    },
    takeEdit: (id) => {
      const box = waiting.get(id);
      if (!box) return;
      const [text, files] = [entry.draft.get(), entry.draft.attachments.get()];
      entry.draft.put(box.get(), box.attachments.get());
      box.put(text, files);
    },
    editQueued: (id, text) =>
      act("editQueued", () => {
        const run = thread.projection.runs.find((item) => item.id === id);
        if (run) thread.setMessageText(run.userMessageId, text);
      }),
    cancelQueued: (id) =>
      act("cancelQueued", () => thread.editQueue((runs) => runs.filter((run) => run.id !== id))),
    sendQueuedNow: (id) =>
      act("sendQueuedNow", () => {
        const queued = thread.projection.runs.find((run) => run.id === id);
        if (!queued) return;
        if (!thread.run) {
          thread.startNext(id);
          thread.say("", { streaming: true });
          return;
        }
        const text = thread.projection.messages.find(
          (entry_) => entry_.id === queued.userMessageId,
        )?.text;
        thread.editQueue((runs) => runs.filter((run) => run.id !== id));
        thread.steer(text ?? "", queued.userMessageId);
      }),
    moveQueued: (id, before) =>
      act("moveQueued", () =>
        thread.editQueue((runs) => {
          const moved = runs.filter((run) => run.id === id);
          const rest = runs.filter((run) => run.id !== id);
          const index = rest.findIndex((run) => run.id === before);
          return index < 0 ? [...rest, ...moved] : rest.toSpliced(index, 0, ...moved);
        }),
      ),
    resume: () =>
      act("resume", () => {
        if (!state.get().resumable) return fail("There is nothing to go on with.");
        thread.startNext();
        thread.say("", { streaming: true });
      }),
    resumeQueue: () =>
      act("resumeQueue", () => {
        thread.startNext();
        thread.say("", { streaming: true });
      }),
    models: createSignal(fakeModels),
    setModel: (modelSelection) => configure("setModel", { modelSelection }),
    setRuntimeMode: (runtimeMode) => configure("setRuntimeMode", { runtimeMode }),
    setInteractionMode: (interactionMode) => configure("setInteractionMode", { interactionMode }),
    draft,
    linkPullRequest: (reference) =>
      act("linkPullRequest", () => {
        const link = world.links().linkPull(reference);
        if (!link) return fail("Enter the address of a pull request, or its number.");
        entry.pullRequests = [
          ...(entry.pullRequests ?? []).filter(({ key }) => key !== link.key),
          link,
        ];
      }),
    unlinkPullRequest: (key) =>
      act("unlinkPullRequest", () => {
        entry.pullRequests = (entry.pullRequests ?? []).filter((link) => link.key !== key);
      }),
    watchPullRequest: (key, watched) =>
      act("watchPullRequest", () => {
        entry.pullRequests = (entry.pullRequests ?? []).map((link) =>
          link.key === key ? { ...link, watched } : link,
        );
      }),
    linkIssue: (url) =>
      act("linkIssue", () => {
        const link = world.links().linkIssue(url);
        if (!link) return fail("This address is no issue of a project on that machine.");
        entry.issues = [...(entry.issues ?? []).filter(({ key }) => key !== link.key), link];
      }),
    unlinkIssue: (key) =>
      act("unlinkIssue", () => {
        entry.issues = (entry.issues ?? []).filter((link) => link.key !== key);
      }),
    answerSecret: (id, values) =>
      act("answerSecret", () => {
        const asked = requests().find((request) => request.id === id);
        if (asked?.kind !== "secret") return fail("This is already answered.");
        if (asked.fields.some(({ name, optional }) => !optional && !values[name]?.trim()))
          return fail("Fill in every field first.");
        thread.endRequest(id, "saved").say("Thanks, that worked.").say("", { streaming: true });
      }),
    answerSecretFrom: (id, _source, reference) =>
      act("answerSecretFrom", () => {
        const asked = requests().find((request) => request.id === id);
        if (asked?.kind !== "secret") return fail("This is already answered.");
        if (!isReference(reference)) return fail(WRONG);
        thread.endRequest(id, "saved").say("Thanks, that worked.").say("", { streaming: true });
      }),
    storeSecret: (name, from) =>
      simulation.act("storeSecret", environmentId, () =>
        !/^[a-z_]\w*$/iu.test(name.trim())
          ? fail("Name it like a variable: letters, digits and _, not beginning with a digit.")
          : "value" in from
            ? from.value.trim() === ""
              ? fail("Enter the secret.")
              : stored(name)
            : isReference(from.reference)
              ? stored(name)
              : fail(WRONG),
      ),
    declineSecret: (id) =>
      act("declineSecret", () => {
        if (requests().find((request) => request.id === id)?.kind !== "secret")
          return fail("This is already answered.");
        thread
          .endRequest(id, "declined")
          .say("Then I leave that out.")
          .say("", { streaming: true });
      }),
    answerFeedback: (id, answer) =>
      act("answerFeedback", () => {
        if (requests().find((request) => request.id === id)?.kind !== "feedback")
          return fail("This is already answered.");
        thread.endRequest(id, answer === "decline" ? "declined" : "sent");
      }),
    sendGuest: (id) =>
      act("sendGuest", () => {
        const message = answerFakeGuest(thread, id, "sent");
        if (message === null) return fail("This message was answered already.");
        const waits = thread.run !== undefined;
        thread.ask(message.text, { queued: waits });
        if (!waits) thread.say("", { streaming: true });
      }),
    dismissGuest: (id) =>
      act("dismissGuest", () => {
        if (answerFakeGuest(thread, id, "dismissed") === null)
          return fail("This message was answered already.");
      }),
    retryTurn: async () => {
      const last = failedMessage(thread.projection);
      if (last === null || thread.run) return fail("There is no failed turn to try again.");
      return sendFake(world, entry, {
        id: world.nextId(),
        text: last.text,
        attachments: attachmentsOf(last.attachments ?? []),
        delivery: "send",
        problem: null,
      });
    },
    dismissSuggestedPrompt: () => {
      entry.suggestedPrompt = null;
      refresh();
    },
    cancelSetup: () =>
      act("cancelSetup", () => {
        if (!entry.setup?.canCancel) return fail("The setup is over already.");
        entry.setup = cancelFakeSetup(entry.setup, thread.now);
      }),
    retrySetup: () =>
      act("retrySetup", () => {
        if (!entry.setup?.canRetry) return fail("There is no failed setup to try again.");
        entry.setup = startFakeSetup(thread.now);
      }),
    ...fakeHistory(world, entry, (messageId) => {
      const index = thread.projection.visibleTurnItems.findIndex(
        ({ item }) => "messageId" in item && item.messageId === messageId,
      );
      if (index < 0) return false;
      earlier = Math.min(earlier, index);
      refresh();
      return true;
    }),
    close: () => void entry.changed.delete(refresh),
  };
}
