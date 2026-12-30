/** One thread with given entries, for tests of how each kind looks. Folds and groups hold back what is in them. */
import { type EnvironmentId, MessageId, RunId } from "@t3tools/contracts/baseSchemas";
import { createFakeClient, FAKE_NOW, type FakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import type { Entry, OpenThread, Overview, ThreadRow } from "../../client/types.ts";

// The stored screens show local times.
process.env.TZ = "Europe/Berlin";
const DAY = Date.parse("2026-12-29T00:00:00+01:00");

/** `14:02` or `14:02:30` on the day of the made-up data. */
export function at(time: string): number {
  const [hours = 0, minutes = 0, seconds = 0] = time.split(":").map(Number);
  return DAY + ((hours * 60 + minutes) * 60 + seconds) * 1_000;
}

type Own<K extends Entry["kind"]> = Omit<
  Extract<Entry, { kind: K }>,
  "kind" | "key" | "revision" | "at" | "runId"
>;
type Defaults = { [K in Entry["kind"]]: Partial<Own<K>> };
const DEFAULTS: Defaults = {
  message: { from: "agent", streaming: false, steered: false, attachments: [], thread: null },
  fold: { open: false, agents: null },
  work: { open: false, state: "done", thought: null, declined: 0, stopped: 0 },
  tool: { action: "command", state: "done", grouped: false, more: true },
  thought: { live: false, grouped: false, more: true },
  busy: {},
  plan: { live: false },
  tasks: {},
  changes: {},
  subagents: { open: false },
  subagent: { state: "done", progress: null, thread: null, more: true },
  error: { hint: null, retrying: false, more: false },
  notice: { level: "info", thread: null, more: false },
  queued: { attachments: [] },
  unconfirmed: { attachments: [], problem: null, state: "sending" },
  setup: { state: "running", problem: null, canCancel: false, canRetry: false, branch: null },
  elsewhere: {},
};

let count = 0;
/** An entry with everything a test does not care about filled in. */
export function entry<K extends Entry["kind"]>(
  kind: K,
  time: string,
  own: Partial<Own<K>> &
    Pick<Own<K>, Exclude<keyof Own<K>, keyof Defaults[K]>> & {
      readonly run?: string;
    },
): Entry {
  count += 1;
  const { run = "run", ...rest } = own;
  const key = `${kind}:${count}`;
  return {
    key,
    revision: 1,
    at: at(time),
    runId: RunId.make(run),
    kind,
    ...(kind === "message" && { id: MessageId.make(key) }),
    ...(kind === "changes" && { runId: RunId.make(run) }),
    ...DEFAULTS[kind],
    ...rest,
  } as unknown as Entry;
}

/** What is behind a fold or a group and only there while it is open. */
export interface Behind {
  readonly head: Entry;
  readonly rows: ReadonlyArray<Entry | Behind>;
}
export type Script = ReadonlyArray<Entry | Behind>;
export const behind = (head: Entry, ...rows: Script): Behind => ({ head, rows });

export interface Scene {
  readonly client: FakeClient;
  /** Keys to open the thread from the start screen. */
  readonly keys: string;
  readonly change: (patch: Partial<OpenThread>, script?: Script) => void;
  /** What was asked of the thread, `send Hello queue`. */
  readonly calls: ReadonlyArray<string>;
}

const TITLE = "Golden score timer drifts after a pause";

export function createScene(
  script: Script,
  options: {
    readonly thread?: Partial<OpenThread>;
    readonly row?: Partial<ThreadRow>;
    readonly details?: Readonly<Record<string, string>>;
  } = {},
): Scene {
  const client = createFakeClient();
  const calls: Array<string> = [];
  const base = client.overview.get();
  const first = base.threads.find((row) => row.title === TITLE)!;
  const row: ThreadRow = {
    ...first,
    unread: false,
    updatedAt: FAKE_NOW,
    ...options.row,
  };
  const overview = createSignal<Overview>({
    ...base,
    threads: [row, ...base.threads.filter((each) => each.key !== row.key)],
  });
  client.overview.subscribe(() => {
    const now = client.overview.get();
    overview.set({ ...overview.get(), hosts: now.hosts });
  });

  const real = client.open(row.ref);
  const open = new Map<string, boolean>();
  let current = script;
  let patch = options.thread ?? {};
  const flat = (rows: Script): Array<Entry> =>
    rows.flatMap((each) => {
      if (!("head" in each)) return [each];
      const { head } = each;
      const isOpen = open.get(head.key) ?? ("open" in head && head.open);
      const changed = open.has(head.key);
      const shown = (changed ? { ...head, open: isOpen, revision: 2 } : head) as Entry;
      return [shown, ...(isOpen ? flat(each.rows) : [])];
    });
  const read = (): OpenThread => ({
    ...real.get(),
    running: false,
    runningSince: null,
    seenAt: null,
    upTo: FAKE_NOW,
    settings: {
      ...real.get().settings,
      runtimeMode: "full-access",
    },
    ...patch,
    entries: flat(current),
  });
  const state = createSignal(read());
  const done = (what: string) => {
    calls.push(what);
    return Promise.resolve({ ok: true as const });
  };
  const allDetails = options.details ?? {};
  const handle: ReturnType<FakeClient["open"]> = {
    ...real,
    get: state.get,
    subscribe: state.subscribe,
    toggle: (key) => {
      const now = state.get().entries.find((each) => each.key === key);
      open.set(key, !(now && "open" in now && now.open));
      state.set(read());
    },
    detail: async (key) => {
      const now = state.get().entries.find((each) => each.key === key);
      return allDetails[now && "label" in now ? now.label : (now?.kind ?? "")] ?? null;
    },
    seen: (upTo) => void calls.push(`seen ${upTo}`),
    send: async (text, delivery) => {
      calls.push(`send ${text} ${delivery}`);
      // As in the client: what was typed beside it stays.
      if (real.draft.get() === text) real.draft.set("");
      return { ok: true, id: "sent", state: "delivered", delivery };
    },
    redirect: async (text) => {
      calls.push(`redirect ${text}`);
      real.draft.set("");
      return { ok: true, id: "sent", state: "delivered", delivery: "steer" };
    },
    resume: () => done("resume"),
    setModel: ({ model }) => done(`model ${model}`),
    retryTurn: async () => {
      calls.push("retry turn");
      return { ok: true, id: "again", state: "delivered", delivery: "send" };
    },
    dismiss: () => done("dismiss"),
    sendGuest: () => done("send guest"),
    dismissGuest: () => done("dismiss guest"),
    setInteractionMode: (mode) => done(`mode ${mode}`),
    answerSecret: (_id, values) => done(`secret for ${Object.keys(values).join(",")}`),
    declineSecret: () => done("decline secret"),
    answerFeedback: (_id, answer) => done(`feedback ${answer}`),
    cancelSetup: () => done("cancel setup"),
    retrySetup: () => done("retry setup"),
    implementPlan: async (_id, where) => {
      calls.push(`implement ${where}`);
      return { ok: true, id: "plan", state: "delivered", delivery: "send", ref: row.ref };
    },
    editQueued: (_id, text, files = []) =>
      done(`edit ${text} ${files.map(({ name }) => name).join(",")}`),
    decide: (_id, decision) => done(`decide ${decision}`),
    answer: (_id, answers) => done(`answer ${JSON.stringify(answers)}`),
    retryUnconfirmed: async (id) => {
      calls.push(`retry ${id}`);
      return { ok: true, id, state: "delivered", delivery: "send" };
    },
    close: () => {},
  };
  return {
    client: {
      ...client,
      overview,
      open: (ref) => (ref.threadId === row.ref.threadId ? handle : client.open(ref)),
    },
    keys: "<ctrl+k>golden<enter>",
    calls,
    change: (next, rows) => {
      patch = { ...patch, ...next };
      if (rows) current = rows;
      state.set(read());
    },
  };
}
export type { EnvironmentId };
