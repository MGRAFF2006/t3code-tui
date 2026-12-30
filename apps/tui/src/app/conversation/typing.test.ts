/** Somebody types while a request appears. Words never answer it, and a lone `y` does once, when it could be read. */
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";
import { createSignal } from "../../client/signal.ts";
import type { FakeClient } from "../../client/fake.ts";
import type { OpenThread, Request } from "../../client/types.ts";
import { createTestApp, type TestApp } from "../testing.ts";
import { at, createScene, entry } from "./scene.ts";
import * as scenes from "./scenes.ts";

const TIMES = [0, 50, 300, 600, 1_500];
const WORDS = ["you are", "yes also", "and", "no wait", "are you done<enter>"];

type Who = "the thread" | "a subagent";
/** A thread where `ask` makes a request appear, its own or that of a subagent. */
const stage = (who: Who, waits: boolean) => {
  const child = createScene([])
    .client.overview.get()
    .threads.find(({ title }) => title.startsWith("Add keyboard"))!.ref;
  const scene = createScene(
    [
      entry("message", "14:00", { from: "you", text: "Split this" }),
      entry("subagent", "14:01", {
        label: "Check the display",
        state: "running",
        thread: child,
        startedAt: at("14:01"),
        endedAt: null,
      }),
    ],
    { thread: { running: true }, ...(waits && { row: { status: "approval" } }) },
  );
  const answers: Array<string> = [];
  const real = scene.client.open(child);
  const state = createSignal<OpenThread>({ ...real.get(), requests: [] });
  const agents = createSignal({
    loading: false,
    working: 1,
    agents: [
      {
        key: "child",
        depth: 0,
        label: "Check the display",
        model: "Haiku 5.5",
        state: "running" as "running" | "waiting",
        progress: null,
        thread: child,
        elsewhere: null,
        startedAt: at("14:01"),
        endedAt: null,
        canStop: true,
      },
    ],
  });
  const client: FakeClient = {
    ...scene.client,
    agents: () => ({ ...agents, stop: async () => ({ ok: true }), close: () => {} }),
    open: (ref) =>
      ref.threadId === child.threadId
        ? {
            ...real,
            ...state,
            decide: async (_id, decision) => {
              answers.push(decision);
              return { ok: true };
            },
            close: () => {},
          }
        : scene.client.open(ref),
  };
  const ask = (requests: ReadonlyArray<Request>) => {
    if (who === "the thread") return scene.change({ requests });
    state.set({ ...state.get(), requests });
    const [agent] = agents.get().agents;
    agents.set({ ...agents.get(), agents: [{ ...agent!, state: "waiting" }] });
  };
  return {
    scene,
    client,
    ask,
    answers: () => [
      ...answers,
      ...scene.calls.filter((call) => /^(?:decide|redirect)/u.test(call)),
    ],
  };
};
/** Letters at the pace of somebody who types. */
const type = async (test: TestApp, text: string, pace = 90) => {
  for (const part of text.match(/<[^>]+>|./gsu) ?? []) {
    await test.play(part);
    await test.pass(pace);
  }
};
const cases = (["the thread", "a subagent"] as const).flatMap((who) =>
  TIMES.map((after) => [who, after] as const),
);

describe.each(cases)("a request of %s, %i ms after it appeared", (who, after) => {
  it("is not answered by words in the box, which keeps the cursor", async () => {
    for (const words of WORDS) {
      const { scene, client, ask, answers } = stage(who, false);
      const test = createTestApp({ client });
      await test.play(scene.keys);
      await test.pass(400);
      ask([scenes.approvalRequest()]);
      await test.pass(after);
      expect(test.screen.text()).toContain("Pending Approval");
      const text = words.replace("<enter>", "");
      await type(test, text);
      expect(test.screen.text()).toContain(`❯ ${text}`);
      // After a second Enter does what the rule above the box says by then.
      if (words !== text && after < 300) {
        const { scene: next, client: other, ask: again, answers: given } = stage(who, false);
        const fast = createTestApp({ client: other });
        await fast.play(next.keys);
        await fast.pass(400);
        again([scenes.approvalRequest()]);
        await fast.pass(after);
        await fast.play(words);
        await fast.pass(500);
        expect(given()).toEqual([]);
        expect(next.calls.filter((call) => call.startsWith("send"))).toEqual([]);
        expect(fast.screen.text()).toContain(`❯ ${text}`);
      }
      await test.pass(1_500);
      expect(answers()).toEqual([]);
    }
  });

  it("is not answered by words either when it has the keys", async () => {
    for (const words of WORDS) {
      const { scene, client, ask, answers } = stage(who, true);
      ask([scenes.approvalRequest()]);
      const test = createTestApp({ client });
      await test.play(scene.keys);
      await test.pass(after);
      await type(test, words);
      if (after >= 300) expect(test.screen.row(23)).toContain("Tab writes");
      await test.pass(1_500);
      await test.play("<enter>");
      await test.pass(1_500);
      expect(answers()).toEqual([]);
    }
  });

  it(`is answered ${after < 300 ? "by no y, because nobody has read it" : "once by a lone y"}`, async () => {
    const { scene, client, ask, answers } = stage(who, true);
    ask([scenes.approvalRequest()]);
    const test = createTestApp({ client });
    await test.play(scene.keys);
    await test.pass(after);
    const place = test.screen.find("y  Approve")!;
    const isDim = test.screen.cell(place.x, place.y).ink === "quiet";
    expect(isDim).toBe(after < 300);
    await test.play("y");
    expect(answers()).toEqual([]);
    await test.pass(1_500);
    expect(answers()).toHaveLength(after < 300 ? 0 : 1);
    if (after >= 300) expect(answers()[0]).toMatch(/accept$/u);
  });
});

it.each(["the thread", "a subagent"] as const)(
  "takes no key for the next request of %s before it can be read",
  async (who) => {
    const next = scenes.approvalRequest({ id: RuntimeRequestId.make("next"), detail: "rm -rf ." });
    const { scene, client, ask, answers } = stage(who, true);
    ask([scenes.approvalRequest(), next]);
    const test = createTestApp({ client });
    await test.play(scene.keys);
    await test.pass(400);
    await test.play("y");
    await test.pass(250);
    expect(answers()).toHaveLength(1);
    ask([next]);
    await test.pass(400);
    const isDim = () => {
      const place = test.screen.find("y  Approve")!;
      return test.screen.cell(place.x, place.y).ink === "quiet";
    };
    expect(isDim()).toBe(true);
    await test.play("y");
    await test.pass(500);
    expect(answers()).toHaveLength(1);
    expect(isDim()).toBe(false);
    await test.play("y");
    await test.pass(250);
    expect(answers()).toHaveLength(2);
  },
);

it("says that another window was faster", async () => {
  const scene = scenes.approval();
  const test = createTestApp({
    client: {
      ...scene.client,
      open: (ref) => ({
        ...scene.client.open(ref),
        decide: async (id) => ({ ok: false, message: `Runtime request ${id} is not pending` }),
      }),
    },
  });
  await test.play(scene.keys);
  await test.pass(400);
  await test.play("y");
  await test.pass(250);
  expect(test.screen.text()).toContain("Already answered in another window.");
});
