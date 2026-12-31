/** What somebody typed or ticked survives a look at another thread and a new start, and Enter means the same after it. */
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";
import type { Request } from "../../client/types.ts";
import { createTestApp, type TestApp } from "../testing.ts";
import { createScene, entry, type Scene } from "./scene.ts";
import * as asks from "./scenes-asks.ts";

/** Away and back in the same window, or in the window of the next start. */
const RETURNS = {
  "another thread": async (test: TestApp, { keys }: Scene) => {
    await test.play("<ctrl+k>member<enter>");
    await test.pass(1_500);
    await test.play(keys);
    await test.pass(1_500);
    return test;
  },
  "a new start": async (_test: TestApp, { client, keys }: Scene) => {
    const next = createTestApp({ client });
    await next.play(keys);
    await next.pass(1_500);
    return next;
  },
};
const WAYS = Object.keys(RETURNS) as ReadonlyArray<keyof typeof RETURNS>;
const open = async (scene: Scene) => {
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(1_500);
  return test;
};
const answers = ({ calls }: Scene) => calls.filter((call) => call.startsWith("answer"));

it.each(WAYS)("keeps a half-filled form over %s", async (way) => {
  const scene = asks.question();
  const test = await open(scene);
  await test.play("2");
  await test.pass(1_500);
  await test.play("1");
  await test.pass(1_500);
  await test.play("3");
  await test.pass(1_500);
  const back = await RETURNS[way](test, scene);
  expect(back.screen.text()).toContain("2 of 3");
  expect(back.screen.text()).toMatch(/1 {2}✓ Kinder/u);
  expect(back.screen.text()).toMatch(/3 {2}✓ Erwachsene/u);
  await back.play("<enter>");
  await back.pass(1_500);
  await back.play("<tab>", "Bitte bald", "<enter>");
  await back.pass(100);
  const [answer = ""] = answers(scene);
  expect(answer).toContain("2026-01-12");
  expect(answer).toContain('["Kinder","Erwachsene"]');
  expect(answer).toContain("Bitte bald");
  // Nothing of it stays for later.
  expect(scene.client.open(scene.client.overview.get().threads[0]!.ref).formBox().get()).toBe("");
});

it("shows nothing old at another question, also when it has the same number", async () => {
  const scene = asks.question();
  const thread = scene.client.open(scene.client.overview.get().threads[0]!.ref);
  const [request] = thread.get().requests;
  if (request?.kind !== "question") throw new Error("No question.");
  const test = await open(scene);
  await test.play("2");
  await test.pass(1_500);
  await test.play("1");
  await test.pass(1_500);
  scene.change({ requests: [{ ...request, createdAt: 5 }] });
  const back = await RETURNS["a new start"](test, scene);
  expect(back.screen.text()).toContain("1 of 3");
});

const plain: Request = {
  kind: "question",
  id: RuntimeRequestId.make("name"),
  blocked: null,
  dismissible: false,
  questions: [
    {
      id: "0",
      header: "Name",
      text: "What should it be called?",
      options: [],
      multiple: false,
      freeText: true,
      required: true,
    },
  ],
};
const you = entry("message", "20:50", { from: "you", text: "Add a label" });

it.each(
  WAYS.flatMap((way) => [
    [way, "a question", [plain], "Enter answers with these words", /^answer .*Mat clock/u] as const,
    [
      way,
      "approvals",
      [1, 2, 3].map((id) => asks.approvalRequest({ id: RuntimeRequestId.make(`a${id}`) })),
      "Enter declines all 3 and sends",
      /^redirect Mat clock/u,
    ] as const,
  ]),
)("after %s Enter gives the same words to %s", async (way, _what, requests, says, call) => {
  const scene = createScene([you], { thread: { running: true, requests } });
  const test = await open(scene);
  await test.play("<tab>", "Mat clock");
  expect(test.screen.text()).toContain(says);
  const back = await RETURNS[way](test, scene);
  expect(back.screen.text()).toContain("❯ Mat clock");
  expect(back.screen.text()).toContain(says);
  await back.play("<enter>");
  await back.pass(100);
  expect(scene.calls.filter((each) => call.test(each))).toHaveLength(1);
});

it.each(WAYS)(
  "leaves a message a message that was begun before the question, over %s",
  async (way) => {
    const scene = createScene([you], { thread: { running: true } });
    const test = await open(scene);
    await test.play("By the way");
    scene.change({ requests: [plain] });
    await test.pass(1_500);
    const back = await RETURNS[way](test, scene);
    expect(back.screen.text()).not.toContain("Enter answers");
    await back.play("<enter>");
    await back.pass(100);
    expect(answers(scene)).toEqual([]);
    expect(scene.calls.some((each) => each.startsWith("send By the way"))).toBe(true);
  },
);

it("holds a message back while the thread has not brought yet what waits in it", async () => {
  const scene = createScene([you], {
    thread: { running: true, requests: [] },
    row: { status: "input" },
  });
  const test = await open(scene);
  await test.play("2<enter>");
  await test.pass(100);
  expect(scene.calls.filter((call) => call.startsWith("send"))).toEqual([]);
  expect(test.screen.text()).toContain("Nothing was sent.");
  await test.play("<enter>");
  await test.pass(100);
  expect(scene.calls.filter((call) => call.startsWith("send"))).toHaveLength(1);
});

it("sends a form with a digit and Enter at its last question, however fast", async () => {
  const [first] = plain.kind === "question" ? plain.questions : [];
  const options = ["Red", "Blue"].map((label) => ({ value: label, label, description: "" }));
  const scene = createScene([you], {
    thread: {
      running: true,
      requests: [
        {
          ...plain,
          questions: ["0", "1"].map((id) => ({ ...first!, id, options, freeText: false })),
        } as Request,
      ],
    },
  });
  const test = await open(scene);
  await test.play("1<enter>");
  await test.pass(1_500);
  expect(test.screen.text()).toContain("2 of 2");
  await test.play("2<enter>");
  await test.pass(100);
  expect(answers(scene)).toHaveLength(1);
  expect(answers(scene)[0]).toContain("Blue");
});

it("keeps the marked message that waits in sight while the agent writes", async () => {
  const steps = (count: number) =>
    Array.from({ length: count }, (_, at) => entry("message", "20:51", { text: `Step ${at}.` }));
  const all = steps(60);
  const waiting = ["First", "Second", "Third"].map((text) => entry("queued", "20:52", { text }));
  const scene = createScene([you, ...all.slice(0, 20), ...waiting], { thread: { running: true } });
  const test = await open(scene);
  await test.play("<escape>", "<up>");
  expect(test.screen.text()).toMatch(/▎❯ Second +queued/u);
  for (const count of [25, 40, 60]) {
    scene.change({}, [you, ...all.slice(0, count), ...waiting]);
    await test.pass(100);
    expect(test.screen.text()).toMatch(/▎❯ Second +queued/u);
  }
});

it("marks something in sight when what came in pushed the marked call away", async () => {
  const all = Array.from({ length: 60 }, (_, at) =>
    entry("message", "20:51", { text: `Step ${at}.` }),
  );
  const last = entry("tool", "20:52", { label: "bun test" });
  const end = entry("message", "20:53", { text: "The end." });
  const scene = createScene([you, ...all.slice(0, 20), last, end], { thread: { running: true } });
  const test = await open(scene);
  await test.play("<escape>", "<up>");
  expect(test.screen.text()).toMatch(/▎.*bun test/u);
  scene.change({}, [you, ...all, last, end]);
  await test.pass(100);
  expect(test.screen.text()).not.toContain("bun test");
  expect(test.screen.text()).toMatch(/▎ {2}Step \d+\./u);
});

it.each([
  ["x", /^cancel/u],
  ["<enter>", /^send now/u],
])("does nothing with %s when the marked message has just started by itself", async (key, call) => {
  const waiting = ["First", "Second"].map((text) => entry("queued", "20:52", { text }));
  const scene = createScene([you, ...waiting], {
    thread: { running: true, deliveries: ["steer", "queue"] },
  });
  const did: Array<string> = [];
  const client = {
    ...scene.client,
    open: (ref: Parameters<typeof scene.client.open>[0]) =>
      Object.assign(scene.client.open(ref), {
        cancelQueued: async (id: string) => {
          did.push(`cancel ${id}`);
          return { ok: true as const };
        },
        sendQueuedNow: async (id: string) => {
          did.push(`send now ${id}`);
          return { ok: true as const };
        },
      }),
  };
  const test = createTestApp({ client });
  await test.play(scene.keys);
  await test.pass(1_500);
  await test.play("<escape>", "<up>");
  expect(test.screen.text()).toMatch(/▎❯ First +queued/u);
  scene.change({}, [
    you,
    entry("message", "20:53", { from: "you", text: "First", run: "next" }),
    waiting[1]!,
  ]);
  await test.pass(100);
  expect(test.screen.text()).toMatch(/▎❯ Second +queued/u);
  await test.play(key);
  expect(did).toEqual([]);
  expect(test.screen.text()).toContain("Nothing was done");
  await test.play(key);
  expect(did).toEqual([expect.stringMatching(call)]);
});

it("removes one waiting message after the other as fast as x is pressed", async () => {
  const waiting = ["First", "Second"].map((text) => entry("queued", "20:52", { text }));
  const scene = createScene([you, ...waiting], { thread: { running: true } });
  const did: Array<string> = [];
  const client = {
    ...scene.client,
    open: (ref: Parameters<typeof scene.client.open>[0]) =>
      Object.assign(scene.client.open(ref), {
        cancelQueued: async (id: string) => {
          did.push(id);
          scene.change({}, [you, ...waiting.filter(({ key }) => !did.includes(key))]);
          return { ok: true as const };
        },
      }),
  };
  const test = createTestApp({ client });
  await test.play(scene.keys);
  await test.pass(1_500);
  await test.play("<escape>", "<up>", "x", "x");
  await test.pass(100);
  expect(did).toEqual(waiting.map(({ key }) => key));
});

describe("an answer that is refused", () => {
  const three = (count: number): Request =>
    ({
      ...plain,
      questions: Array.from({ length: count }, (_, at) => ({
        ...(plain.kind === "question" ? plain.questions[0]! : {}),
        id: String(at),
      })),
    }) as Request;
  const home = ({ client }: Scene) => client.overview.get().threads[0]!.ref.environmentId;

  it.each([1, 3])(
    "stays in the box while the machine is away, with %i questions",
    async (count) => {
      const scene = createScene([you], { thread: { running: true, requests: [three(count)] } });
      const test = await open(scene);
      await test.play("<tab>", "Hall C");
      scene.client.fake.disconnect(home(scene));
      await test.pass(1_500);
      await test.play("<enter>");
      expect(test.screen.text()).toContain("❯ Hall C");
      expect(answers(scene)).toEqual([]);
      const back = await RETURNS["a new start"](test, scene);
      expect(back.screen.text()).toContain("❯ Hall C");
      scene.client.fake.reconnect(home(scene));
      await back.pass(1_500);
      expect(back.screen.text()).toContain("Enter answers with these words");
      await back.play("<enter>");
      await back.pass(100);
      if (count === 1) expect(answers(scene)[0]).toContain("Hall C");
      else expect(back.screen.text()).toContain("2 of 3");
    },
  );
});

describe("what was typed for a request that is gone", () => {
  const ask = (id: string) =>
    asks.approvalRequest({ id: RuntimeRequestId.make(id), detail: `run ${id}` });
  const typedAt = async (words: string) => {
    const scene = createScene([you], { thread: { running: true, requests: [ask("one")] } });
    const test = await open(scene);
    await test.play("<tab>", words);
    return { scene, test };
  };

  it.each(["y", "yes", "ja", "ok", "n", "a", "👍"])(
    "goes with it when it is a short answer: %s",
    async (word) => {
      const { scene, test } = await typedAt(word);
      scene.change({ requests: [ask("two")] });
      await test.pass(1_500);
      expect(test.screen.text()).toContain("run two");
      expect(test.screen.text()).toContain(`“${word}” was taken out of the box`);
      await test.play("<enter>");
      await test.pass(1_500);
      await test.play("<enter>");
      expect(scene.calls.filter((call) => /^(?:decide|redirect|send)/u.test(call))).toEqual([]);
    },
  );

  it.each([[[]], [[ask("two")]]])(
    "is not there after a new start either, with %j in its place",
    async (requests) => {
      const { scene, test } = await typedAt("y");
      const next = scene;
      // It is answered in another window while this one is closed.
      await test.play("<ctrl+k>member<enter>");
      await test.pass(500);
      next.change({ requests });
      const back = await RETURNS["a new start"](test, next);
      expect(back.screen.text()).not.toMatch(/❯ y\s/u);
      expect(back.screen.text()).not.toContain("Enter allows");
    },
  );

  it("stays as a message when it is a sentence", async () => {
    const { scene, test } = await typedAt("use the copy of the disk");
    scene.change({ requests: [ask("two")] });
    await test.pass(1_500);
    expect(test.screen.text()).toContain("❯ use the copy of the disk");
    await test.play("<enter>");
    await test.pass(100);
    expect(scene.calls.filter((call) => /^(?:decide|redirect)/u.test(call))).toEqual([]);
    expect(scene.calls.some((call) => call.startsWith("send use the copy"))).toBe(true);
  });
});

it("takes back what it said about a question that is gone, and names no Enter that does nothing", async () => {
  const options = ["Red", "Blue"].map((label) => ({ value: label, label, description: "" }));
  const [first] = plain.kind === "question" ? plain.questions : [];
  const fixed = { ...plain, questions: [{ ...first!, options, freeText: false }] } as Request;
  const scene = createScene([you], { thread: { running: true, requests: [fixed] } });
  const test = await open(scene);
  await test.play("<tab>");
  expect(test.screen.text()).not.toMatch(/Enter (?:queue|send|steer)/u);
  await test.play("green please", "<enter>");
  expect(test.screen.text()).toContain("Nothing was sent.");
  scene.change({ requests: [] });
  await test.pass(100);
  expect(test.screen.text()).not.toContain("Nothing was sent.");
  expect(test.screen.text()).toContain("❯ green please");
});

it("brings files back where they stood in the text", async () => {
  const scene = createScene([you]);
  const test = await open(scene);
  await test.play("Look at this ");
  await scene.client
    .open(scene.client.overview.get().threads[0]!.ref)
    .draft.attach({ path: "/tmp/a.png" });
  await test.pass(100);
  await test.play("and then that ");
  await scene.client
    .open(scene.client.overview.get().threads[0]!.ref)
    .draft.attach({ path: "/tmp/b.png" });
  await test.pass(100);
  await test.play("please");
  const shown =
    /Look at this \[Image 1: a\.png[^\]]*\] and then that \[Image 2: b\.png[^\]]*\]\s+please/u;
  expect(test.screen.text()).toMatch(shown);
  const back = await RETURNS["a new start"](test, scene);
  expect(back.screen.text()).toMatch(shown);
});

it("does not bring back a file that was taken out of the text, unless it is undone", async () => {
  const scene = createScene([you]);
  const { draft } = scene.client.open(scene.client.overview.get().threads[0]!.ref);
  const test = await open(scene);
  await test.play("Look at ");
  await draft.attach({ path: "/tmp/a.png" });
  await test.pass(100);
  await test.play("<backspace><backspace>");
  expect(test.screen.text()).not.toContain("a.png");
  await test.play("<ctrl+z>");
  expect(test.screen.text()).toContain("a.png");
  await test.play("<backspace><backspace>");
  expect(test.screen.text()).not.toContain("a.png");
  const back = await RETURNS["a new start"](test, scene);
  expect(back.screen.text()).toContain("❯ Look at");
  expect(back.screen.text()).not.toContain("a.png");
  expect(draft.attachments.get()).toEqual([]);
});
