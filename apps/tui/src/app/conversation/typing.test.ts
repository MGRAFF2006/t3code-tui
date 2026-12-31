/** Somebody types while a request appears. Words never answer it, and a lone `y` does once, when it could be read. */
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";
import { createSignal } from "../../client/signal.ts";
import type { FakeClient } from "../../client/fake.ts";
import type { OpenThread, Request } from "../../client/types.ts";
import type { Suggestions } from "../../client/areas/suggest/types.ts";
import { createTestApp, type TestApp } from "../testing.ts";
import { at, createScene, entry } from "./scene.ts";
import * as asks from "./scenes-asks.ts";
import { callOf } from "./words.ts";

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
      ask([asks.approvalRequest()]);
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
        again([asks.approvalRequest()]);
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

  it("gives words to the box also when it has the keys, however slowly they come", async () => {
    for (const words of [...WORDS, "yes but", "nein, das"])
      for (const pace of [90, 300, 600]) {
        const { scene, client, ask, answers } = stage(who, true);
        ask([asks.approvalRequest()]);
        const test = createTestApp({ client });
        await test.play(scene.keys);
        await test.pass(after);
        const text = words.replace("<enter>", "");
        await type(test, text, pace);
        expect(test.screen.text()).toContain(`❯ ${text}`);
        await test.pass(1_500);
        expect(answers()).toEqual([]);
      }
  });

  it(`is answered ${after < 300 ? "by no y, because nobody has read it" : "once by a lone y"}`, async () => {
    const { scene, client, ask, answers } = stage(who, true);
    ask([asks.approvalRequest()]);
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
    const next = asks.approvalRequest({ id: RuntimeRequestId.make("next"), detail: "rm -rf ." });
    const { scene, client, ask, answers } = stage(who, true);
    ask([asks.approvalRequest(), next]);
    const test = createTestApp({ client });
    await test.play(scene.keys);
    await test.pass(400);
    await test.play("y");
    await test.pass(750);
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
    await test.pass(750);
    expect(answers()).toHaveLength(2);
  },
);

it("says at once what a letter is about to do, and lets it be confirmed or taken back", async () => {
  const { scene, client, ask, answers } = stage("the thread", true);
  ask([asks.approvalRequest()]);
  const test = createTestApp({ client });
  await test.play(scene.keys);
  await test.pass(400);
  await test.play("n");
  expect(test.screen.text()).toContain("n  Declines it");
  await test.play("<escape>");
  await test.pass(1_500);
  expect(test.screen.text()).toMatch(/n {2}Decline\s/u);
  // Pressed again because nothing seemed to happen.
  await test.play("y");
  await test.pass(300);
  await test.play("y");
  expect(test.screen.text()).toContain("y  Allows it once");
  expect(answers()).toEqual([]);
  await test.play("<enter>");
  expect(answers()).toHaveLength(1);
  await test.pass(1_500);
  expect(answers()).toHaveLength(1);
});

it("says once that a command was stopped", () => {
  expect(
    callOf(
      {
        ...entry("tool", "20:50", { label: "Stopped · Sleep 40 seconds" }),
        state: "stopped",
      } as never,
      null,
    ),
  ).toMatchObject({ verb: "Stopped", what: "Sleep 40 seconds" });
});

it("leaves a question of several out with Enter in the empty box, where it may be left out", async () => {
  const scene = asks.question();
  const [request] = scene.client.open(scene.client.overview.get().threads[0]!.ref).get().requests;
  if (request?.kind !== "question") throw new Error("No question.");
  scene.change({
    requests: [
      {
        ...request,
        questions: request.questions
          .slice(0, 2)
          .map((each, at) => ({ ...each, required: at === 1, mayBeNone: false, freeText: true })),
      },
    ],
  });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(1_500);
  await test.play("<tab>");
  expect(test.screen.row(23)).toContain("Enter skip");
  await test.play("<enter>");
  expect(test.screen.text()).toContain("2 of 2");
  // This one needs an answer, so nothing is promised.
  await test.play("<tab>");
  expect(test.screen.row(23)).not.toMatch(/Enter (?:next|skip|send|answer)/u);
});

describe("a key of the list, typed alone into the box", () => {
  it("answers an approval with what the list says", async () => {
    for (const [letter, decision] of [
      ["y", "accept"],
      ["a", "acceptForSession"],
      ["A", "acceptForSession"],
      // Pressed again, because the first one did nothing.
      ["yy", "accept"],
      ["aa", "acceptForSession"],
      ["n", "decline"],
    ] as const) {
      const { scene, client, ask, answers } = stage("the thread", false);
      const test = createTestApp({ client });
      await test.play(scene.keys);
      await test.pass(400);
      ask([asks.approvalRequest()]);
      await test.pass(1_500);
      await test.play(letter);
      if (letter === "a")
        expect(test.screen.text()).toContain("Enter answers: Always allow this session");
      await test.play("<enter>");
      expect(answers()).toEqual([expect.stringMatching(new RegExp(`${decision}$`, "u"))]);
      expect(scene.calls.some((call) => call.startsWith("redirect"))).toBe(false);
    }
  });

  it("ticks an answer, and shows a conversation before it is sent along", async () => {
    const question = asks.question();
    const [request] = question.client
      .open(question.client.overview.get().threads[0]!.ref)
      .get().requests;
    if (request?.kind !== "question") throw new Error("No question.");
    question.change({
      requests: [
        {
          ...request,
          questions: request.questions.slice(0, 1).map((each) => ({ ...each, multiple: true })),
        },
      ],
    });
    const ticks = createTestApp({ client: question.client });
    await ticks.play(question.keys);
    await ticks.pass(1_500);
    await ticks.play("<tab>", "2", "<enter>");
    expect(ticks.screen.text()).toMatch(/2 {2}✓/u);
    const report = asks.report();
    const test = createTestApp({ client: report.client });
    await test.play(report.keys);
    await test.pass(1_500);
    await test.play("<tab>", "2", "<enter>");
    expect(report.calls.some((call) => call.startsWith("feedback"))).toBe(false);
    await test.play("<enter>");
    expect(report.calls).toContain("feedback send with conversation");
  });
});

describe("words that sound like a yes", () => {
  const typed = async (words: string) => {
    const set = stage("the thread", true);
    set.ask([asks.approvalRequest()]);
    const test = createTestApp({ client: set.client });
    await test.play(set.scene.keys);
    await test.pass(1_500);
    await test.play("<tab>", words);
    const declined = () => set.scene.calls.filter((call) => call.startsWith("redirect"));
    return { ...set, test, declined };
  };

  it.each(["ok", "Yes please", "ja, mach das", "👍", "👍🏽", "passt"])(
    "do nothing with the first Enter: %s",
    async (words) => {
      const { test, declined } = await typed(words);
      expect(test.screen.text()).toContain("Enter does nothing yet: only y, yes or ja allows");
      await test.play("<enter>");
      expect(test.screen.text().replace(/\s+/gu, " ")).toContain(
        "Nothing done: only y, yes or ja allows. Enter again declines and sends this.",
      );
      // A double press is one.
      await test.play("<enter>");
      expect(test.screen.text()).toContain("Nothing done");
      await test.pass(400);
      expect(declined()).toEqual([]);
      await test.play("<enter>");
      expect(test.screen.text()).not.toContain("Nothing done");
      await test.pass(100);
      expect(declined()).toHaveLength(1);
    },
  );

  it.each(["ok but use the copy instead", "okra is a plant", "no"])(
    "are not those that say something else: %s",
    async (words) => {
      const { test, answers } = await typed(words);
      expect(test.screen.text()).toContain("Enter declines this");
      await test.play("<enter>");
      await test.pass(100);
      expect(answers()).toHaveLength(1);
    },
  );

  it("hold for each request anew", async () => {
    const { test, ask, declined } = await typed("ok");
    await test.play("<enter>");
    await test.pass(400);
    await test.play("<enter>");
    await test.pass(100);
    ask([asks.approvalRequest({ id: RuntimeRequestId.make("another") })]);
    await test.pass(1_500);
    await test.play("ok", "<enter>");
    await test.pass(400);
    expect(declined()).toHaveLength(1);
  });
});

it("shows that a only marks its line, and what Enter does there", async () => {
  const { scene, client, ask, answers } = stage("the thread", true);
  ask([asks.approvalRequest()]);
  const test = createTestApp({ client });
  await test.play(scene.keys);
  await test.pass(1_500);
  expect(test.screen.text()).toContain("y n answer   a then Enter");
  await test.play("a");
  await test.pass(1_500);
  expect(answers()).toEqual([]);
  expect(test.screen.text()).toContain("Enter allow for this session");
  expect(test.screen.text()).not.toContain("then Enter");
  await test.play("<enter>");
  expect(answers()).toHaveLength(1);
});

it.each([
  ["y", "allows it once"],
  ["use the copy", "declines it and sends your words"],
])("says what the second Enter does when a request just came: %s", async (words, says) => {
  const { scene, client, ask } = stage("the thread", false);
  const test = createTestApp({ client });
  await test.play(scene.keys);
  ask([asks.approvalRequest()]);
  await test.play(words, "<enter>");
  expect(test.screen.text()).toContain("Nothing was sent, because a request just came.");
  expect(test.screen.text().replace(/\s+/gu, " ")).toContain(`Enter again ${says}`);
});

describe("words typed at a request", () => {
  it("do nothing with an Enter that comes with them, and a second one sends them", async () => {
    const { scene, client, ask, answers } = stage("the thread", true);
    ask([asks.approvalRequest()]);
    const test = createTestApp({ client });
    await test.play(scene.keys);
    await test.pass(1_500);
    await test.play("now it works<enter>");
    await test.pass(100);
    expect(test.screen.text()).toContain("Nothing was sent. Enter again sends this.");
    expect(test.screen.text()).toContain("❯ now it works");
    expect(scene.calls.filter((call) => call.startsWith("redirect"))).toEqual([]);
    expect(answers()).toEqual([]);
    await test.play("<enter>");
    expect(scene.calls.filter((call) => call.startsWith("redirect"))).toHaveLength(1);
  });

  it("can begin with /", async () => {
    const { scene, client, ask } = stage("the thread", true);
    ask([asks.approvalRequest()]);
    const test = createTestApp({ client });
    await test.play(scene.keys);
    await test.pass(1_500);
    await test.play("/side Why?");
    expect(test.screen.text()).toContain("❯ /side Why?");
  });
});

it("takes a lone answer that was in the box before its request, and says so", async () => {
  const { scene, client, ask, answers } = stage("the thread", false);
  const test = createTestApp({ client });
  await test.play(scene.keys, "y");
  ask([asks.approvalRequest()]);
  await test.pass(1_500);
  expect(test.screen.text()).toContain("Enter allows this once");
  await test.play("<enter>");
  expect(answers()).toHaveLength(1);
});

describe("a number at a question", () => {
  const ask = async (multiple = false) => {
    const scene = asks.question();
    const [request] = scene.client.open(scene.client.overview.get().threads[0]!.ref).get().requests;
    if (request?.kind !== "question") throw new Error("No question.");
    scene.change({
      requests: [
        {
          ...request,
          questions: request.questions.slice(0, 1).map((each) => ({ ...each, multiple })),
        },
      ],
    });
    const test = createTestApp({ client: scene.client });
    await test.play(scene.keys);
    await test.pass(400);
    const answers = () => scene.calls.filter((call) => call.startsWith("answer"));
    return { test, answers };
  };

  it.each(["2 Sachen fehlen noch", "1. zuerst", "2x bitte", "12 Dateien", "11 Dateien"])(
    "begins the sentence %s, however slowly it comes",
    async (words) => {
      for (const multiple of [false, true])
        for (const pace of [90, 200, 400, 600]) {
          const { test, answers } = await ask(multiple);
          await type(test, words, pace);
          await test.pass(1_500);
          expect(answers()).toEqual([]);
          expect(test.screen.text()).toContain(`❯ ${words}`);
          expect(test.screen.text()).not.toMatch(/\d {2}✓/u);
        }
    },
  );

  it("answers after a rest, says so before, and at once with Enter", async () => {
    for (const enter of [false, true]) {
      const { test, answers } = await ask();
      await test.play("2");
      expect(test.screen.text()).toMatch(/2 {2}Answers: /u);
      expect(answers()).toEqual([]);
      if (enter) await test.play("<enter>");
      else await test.pass(750);
      expect(answers()).toHaveLength(1);
    }
    const { test, answers } = await ask(true);
    await test.play("1", "2");
    await test.pass(1_000);
    expect(test.screen.text().match(/\d {2}✓/gu)).toHaveLength(2);
    expect(answers()).toEqual([]);
  });
});

it("^S in an empty box brings back what was put aside, and never sends what waits", async () => {
  const queued = entry("queued", "20:51", { text: "Then the tests" });
  for (const running of [false, true])
    for (const waits of [false, true]) {
      const you = entry("message", "20:50", { from: "you", text: "Go" });
      const scene = createScene(waits ? [you, queued] : [you], {
        thread: { running, deliveries: running ? ["send", "queue", "steer"] : ["send"] },
      });
      const test = createTestApp({ client: scene.client });
      const ref = scene.client.overview.get().threads[0]!.ref;
      const { draft } = scene.client.open(ref);
      draft.set("half a thought");
      await scene.client.stashDraft(draft, ref.environmentId);
      await test.play(scene.keys);
      const hints = test.screen.row(23);
      expect(hints.match(/\^S [a-z ]+/gu)?.map((each) => each.trim())).toEqual(["^S take back"]);
      await test.play("<ctrl+s>");
      await test.pass(100);
      expect(test.screen.text()).toContain("❯ half a thought");
      expect(test.client.stash.get()).toEqual([]);
      await test.play("<ctrl+k>first queued");
      expect(test.screen.text().includes("Send the first queued message now")).toBe(waits);
    }
});

it("begins at what waits, also when that comes a moment after the thread", async () => {
  const { scene, client, ask, answers } = stage("the thread", true);
  const test = createTestApp({ client });
  await test.play(scene.keys);
  await test.pass(400);
  ask([asks.approvalRequest()]);
  await test.pass(400);
  await test.play("y<enter>");
  expect(answers()).toHaveLength(1);
});

it("says that another window was faster", async () => {
  const scene = asks.approval();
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
  await test.pass(750);
  expect(test.screen.text()).toContain("Already answered in another window.");
});

it.each(["@m3", "#41", "$re"])(
  "waits with Enter for the rows of %s that are not even asked for yet",
  async (word) => {
    const scene = createScene([entry("message", "20:50", { from: "you", text: "Go" })]);
    const state = createSignal<Suggestions>({
      text: "",
      cursor: 0,
      at: null,
      items: [],
      pending: false,
      problem: null,
    });
    const answer = (items: Suggestions["items"], pending = false) =>
      state.set({
        text: word,
        cursor: word.length,
        at: { start: 0, end: word.length, query: word.slice(1) },
        items,
        pending,
        problem: null,
      });
    const suggester = { ...state, update: () => {}, close: () => {} };
    const test = createTestApp({ client: { ...scene.client, suggest: () => suggester } });
    const sent = () => scene.calls.filter((call) => call.startsWith("send"));
    const row = { id: "file:src/m3.ts", kind: "file", label: "m3.ts", description: "src" } as const;
    // All in one go, before the worker has said anything.
    await test.play(scene.keys, `${word}<enter>`);
    expect(sent()).toEqual([]);
    answer([], true);
    answer([{ ...row, insert: "[m3.ts](src/m3.ts) " }]);
    await test.pass(0);
    expect(sent()).toEqual([]);
    expect(test.screen.text()).toMatch(/❯ \S*m3\.ts/u);
    const whole = { ...row, label: word.slice(1), insert: "[whole](src/m3.ts) " };
    const early = async (...items: Suggestions["items"]) => {
      await test.play("<ctrl+u>");
      state.set({ ...state.get(), text: "", cursor: 0, at: null, items: [] });
      await test.play(`${word}<enter>`);
      answer(items);
      await test.pass(0);
    };
    // The message may go on behind a folder, or this is only the beginning of a name.
    await early({ ...whole, id: "folder:src/m3", kind: "folder" });
    await early(whole, { ...whole, id: "file:src/m3x.ts", label: `${word.slice(1)}x.ts` });
    expect(sent()).toEqual([]);
    if (word.startsWith("@")) {
      const typed = word.slice(1);
      await early(
        { ...whole, id: `folder:src/${typed}/more`, kind: "folder", label: `${typed}/more` },
        { ...whole, id: `folder:${typed}`, kind: "folder", label: typed, insert: "[that](m3) " },
      );
      expect(test.client.open(test.app.page().thread!()!).draft.get()).toBe("[that](m3) ");
    }
    // Such a row on the screen says what Enter does.
    await test.play("<ctrl+u>");
    state.set({ ...state.get(), text: "", cursor: 0, at: null, items: [] });
    await test.play(word);
    answer([{ ...whole, id: "folder:src/m3", kind: "folder" }]);
    await test.pass(0);
    expect(test.screen.text()).toContain("Enter take");
    // Whoever chooses a row means that one.
    await test.play("<ctrl+u>", word);
    answer([whole]);
    await test.pass(0);
    expect(test.screen.text()).toContain("Enter send");
    await test.play("<down>");
    expect(test.screen.text()).toContain("Enter take");
    await test.play("<enter>");
    expect(sent()).toEqual([]);
    // A sentence can end with a name that is typed in full.
    await early(whole);
    expect(sent()).toEqual(["send [whole](src/m3.ts) send"]);
    const before = sent().length;
    // Another key takes Enter back.
    await test.play("<ctrl+u>");
    state.set({ ...state.get(), text: "", cursor: 0, at: null, items: [] });
    await test.play(`${word}<enter><escape>`);
    answer([]);
    await test.pass(0);
    expect(sent()).toHaveLength(before);
    // Without a row the text goes as it stands.
    await test.play("<tab>");
    state.set({ ...state.get(), text: "", cursor: 0, at: null, items: [] });
    await test.play("<enter>");
    answer([]);
    await test.pass(0);
    expect(sent().slice(before)).toEqual([`send ${word} send`]);
  },
);

it("leads into the box with Tab when the hint said so and the request went away meanwhile", async () => {
  const scene = createScene([entry("message", "20:50", { from: "you", text: "Go" })], {
    thread: { running: true, requests: [asks.approvalRequest()] },
    row: { status: "approval" },
  });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  expect(test.screen.row(23)).toContain("Tab write instead");
  await test.play("n");
  await test.pass(750);
  // It is declined while somebody still reads the hint and thinks about the words.
  scene.change({ requests: [], running: false }, []);
  await test.pass(4_000);
  await test.play("<tab>Mach es lieber anders");
  expect(test.screen.text()).toContain("❯ Mach es lieber anders");
  // Without such a change Tab leads out, as ever.
  await test.play("<tab>");
  expect(test.screen.row(23)).toContain("Tab write");
  // One that has just appeared takes nobody away from where the hint led.
  scene.change({ requests: [asks.approvalRequest()], running: true });
  await test.pass(200);
  await test.play("<tab>, bitte");
  expect(test.screen.text()).toContain("❯ Mach es lieber anders, bitte");
});

it("lets /plan with words wait while the agent works, as Enter is set", async () => {
  const scene = createScene([entry("message", "20:50", { from: "you", text: "Go" })], {
    thread: { running: true, deliveries: ["send", "queue", "steer", "restart"] },
  });
  const test = createTestApp({ client: scene.client, settings: { enterWhileWorking: "queue" } });
  await test.play(scene.keys, "/plan Move it<enter>");
  await test.pass(100);
  expect(scene.calls).toContain("send Move it queue");
});

it("says of an agent that takes nothing while it works what becomes of the message", async () => {
  const waiting = entry("queued", "20:51", { text: "Then the tests" });
  const scene = createScene([entry("message", "20:50", { from: "you", text: "Go" }), waiting], {
    thread: { running: true, deliveries: ["send", "queue", "restart"] },
  });
  const test = createTestApp({ client: scene.client, settings: { enterWhileWorking: "queue" } });
  const last = () => test.screen.row(23);
  await test.play(scene.keys);
  expect(last()).not.toContain("send queued");
  await test.play("<ctrl+k>first queued message<enter>");
  expect(last()).toContain("Your message goes next.");
  await test.play("Now<ctrl+s>");
  expect(last()).toContain("Enter puts it in line");
  expect(test.screen.text()).toContain("❯ Now");
  await test.play("<ctrl+u><tab>");
  expect(last()).toContain("Enter waits for the agent");
  expect(scene.calls.filter((call) => call.startsWith("send"))).toEqual([]);
  await test.play("<tab>Now<enter>");
  expect(scene.calls).toContain("send Now queue");
});
