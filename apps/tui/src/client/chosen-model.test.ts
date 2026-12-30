import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { expect, it } from "vite-plus/test";
import { chosenModel } from "./chosen-model.ts";
import { FakeThread } from "./fake-thread.ts";
import type { OutboxEntry } from "./outbox.ts";
import type { Pick } from "./picks.ts";
import { createSignal } from "./signal.ts";

const model = (name: string, instance = "one"): ModelSelection => ({
  instanceId: ProviderInstanceId.make(instance),
  model: name,
});
const START = model("start");

/** A thread as T3 keeps it, and what this client has written down. */
function stage() {
  const threadId = ThreadId.make("thread");
  const thread = new FakeThread(threadId, ProjectId.make("project"), "Thread", START, 0);
  let kept: Pick | null = null;
  let unsent: ReadonlyArray<OutboxEntry> = [];
  let providers: ReadonlyArray<ServerProvider> = [];
  const chosen = chosenModel({
    picks: {
      get: () => kept,
      set: (_ref, pick) => void (kept = pick),
      forget: () => {},
      revision: createSignal(0),
    },
    ref: { environmentId: EnvironmentId.make("env"), threadId },
    projection: () => thread.projection,
    listed: () => null,
    unsent: () => unsent,
    providers: () => providers,
  });
  const waiting = (selection: ModelSelection, problem: string | null = null) =>
    ({ modelSelection: selection, problem }) as OutboxEntry;
  return {
    chosen,
    kept: () => kept,
    /** As the program finds it when it starts again. */
    keep: (selection: ModelSelection) => {
      kept = { selection, taken: true };
    },
    remove: () => {
      const runs = thread.projection.runs.filter(({ status }) => status !== "queued");
      thread.projection = { ...thread.projection, runs };
      chosen.settle(true);
    },
    /** On this computer, not on the machine yet. */
    leave: (...models: ReadonlyArray<ModelSelection>) => {
      unsent = models.map((each) => waiting(each));
    },
    refuse: (selection: ModelSelection) => {
      unsent = [waiting(selection, "No.")];
    },
    queue: (selection: ModelSelection) => {
      thread.ask("Next", { queued: true });
      const runs = thread.projection.runs.map((run, index, all) =>
        index === all.length - 1 ? { ...run, modelSelection: selection } : run,
      );
      thread.projection = { ...thread.projection, runs };
    },
    /** As T3 does it: the first in line starts and takes the thread to its own model. */
    startNext: () => {
      const next = thread.projection.runs.find(({ status }) => status === "queued")!;
      thread.projection = {
        ...thread.projection,
        thread: { ...thread.projection.thread, modelSelection: next.modelSelection },
        runs: thread.projection.runs.map((run) =>
          run === next ? { ...run, status: "completed" as const } : run,
        ),
      };
      chosen.settle(true);
    },
    /** T3 or another client changes the model of the thread. */
    change: (selection: ModelSelection) => {
      thread.projection = {
        ...thread.projection,
        thread: { ...thread.projection.thread, modelSelection: selection },
      };
      chosen.settle(true);
    },
    machineHas: (...names: ReadonlyArray<string>) => {
      const models = names.map((slug) => ({ slug }));
      providers = [{ instanceId: START.instanceId, models } as unknown as ServerProvider];
    },
  };
}

it.each(["one", "two"])(
  "keeps the last choice while messages with others start, provider %s",
  (instance) => {
    const { chosen, queue, startNext, change, kept } = stage();
    const [first, last] = [model("first", instance), model("last", instance)];
    chosen.choose(first);
    queue(first);
    chosen.took(first, "1", true);
    chosen.choose(last);
    // The thread may be told at once, and the message in line takes it elsewhere all the same.
    change(last);
    expect(chosen.get()).toEqual(last);
    startNext();
    expect(chosen.get()).toEqual(last);
    // Another client changes nothing about a choice that no message has taken.
    change(model("elsewhere"));
    expect(chosen.get()).toEqual(last);
    queue(last);
    chosen.took(last, "2", true);
    startNext();
    expect(chosen.get()).toEqual(last);
    // The thread has got there. From now on it may be changed from elsewhere.
    expect(kept()).toBe(null);
    change(model("elsewhere"));
    expect(chosen.get()).toEqual(model("elsewhere"));
  },
);

it("keeps the choice that went past a message in line, which runs later with another one", () => {
  const { chosen, queue, startNext, change, kept } = stage();
  queue(model("earlier"));
  chosen.choose(model("wanted"));
  // A stopped turn goes on, or a message steers it, before the queue does.
  chosen.took(model("wanted"), "1", false);
  change(model("wanted"));
  startNext();
  expect(chosen.get()).toEqual(model("wanted"));
  chosen.took(model("wanted"), "2", false);
  change(model("wanted"));
  expect(kept()).toBe(null);
});

it("keeps the choice when the message that had taken it is removed", () => {
  const { chosen, queue, remove } = stage();
  chosen.choose(model("wanted"));
  queue(model("wanted"));
  chosen.took(model("wanted"), "1", true);
  chosen.notTaken();
  remove();
  expect(chosen.get()).toEqual(model("wanted"));
});

it("follows the thread when the choice was sent before the program ended and changed elsewhere since", () => {
  const { chosen, keep, change, kept } = stage();
  keep(model("sent"));
  change(model("elsewhere"));
  expect(chosen.get()).toEqual(model("elsewhere"));
  expect(kept()).toBe(null);
});

it("says without a choice what the last message in line will run on", () => {
  const { chosen, queue, leave, refuse } = stage();
  expect(chosen.get()).toEqual(START);
  queue(model("queued"));
  expect(chosen.get()).toEqual(model("queued"));
  leave(model("offline"), model("later"));
  expect(chosen.get()).toEqual(model("later"));
  // A refused one changes nothing.
  refuse(model("refused"));
  expect(chosen.get()).toEqual(model("queued"));
});

it("lets a choice go when the machine has lost it, and takes a refused one back", () => {
  const { chosen, machineHas, kept } = stage();
  chosen.choose(model("gone"));
  machineHas("start", "other");
  expect(chosen.lost()).toEqual(model("gone"));
  expect(chosen.get()).toEqual(START);
  chosen.forgetLost();
  expect(kept()).toBe(null);
  chosen.choose(model("other"));
  chosen.takeBack(model("start"), null);
  expect(chosen.get()).toEqual(model("other"));
  chosen.takeBack(model("other"), null);
  expect(chosen.get()).toEqual(START);
});
