import { expect, it } from "vite-plus/test";
import { createFakeClient, type FakeClient } from "../../client/fake.ts";
import type { ThreadHandle } from "../../client/types.ts";
import { createTestApp } from "../testing.ts";

it("rewinds to a message of yours, but not over a text that is in the box", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "Halb fertig");
  await test.play("<ctrl+k>rewind conv<enter>");
  expect(test.screen.text()).toContain("Send or clear what is in the box first");
  await test.play("<escape><ctrl+u>");
  await test.play("<ctrl+k>rewind conv<enter>", "keep the filter<enter>");
  expect(test.screen.text()).toContain("This message and its answer leave the thread.");
  await test.play("1");
  expect(test.screen.text()).toContain("❯ And keep the filter?");
  expect(test.screen.text()).not.toContain("The filter is a form now");
});

it("forks and brings the result back to the thread it came from", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "<ctrl+k>fork thread<enter>");
  const fork = test.app.openKey();
  await test.play("<ctrl+k>merge back<enter>");
  expect(test.app.openKey()).not.toBe(fork);
  expect(test.screen.row(0)).toContain("Move member list to server rendering");
});

/** The threads answer this only when it is let go. */
function held(name: "canRewind" | "rewind" | "fork" | "mergeBack") {
  const fake = createFakeClient();
  const waiting: Array<() => void> = [];
  const client: FakeClient = {
    ...fake,
    open: (ref) => {
      const handle: ThreadHandle = fake.open(ref);
      const real = handle[name] as (...given: ReadonlyArray<unknown>) => Promise<unknown>;
      return Object.defineProperty(Object.create(handle) as ThreadHandle, name, {
        value: async (...given: ReadonlyArray<unknown>) => {
          await new Promise<void>((resolve) => waiting.push(resolve));
          return real(...given);
        },
      });
    },
  };
  const test = createTestApp({ client });
  const answer = async () => {
    waiting.shift()!();
    await test.pass(1);
  };
  return { ...test, answer, asked: () => waiting.length };
}
const MEMBER = "<ctrl+k>member<enter>";
const GOLDEN = "<ctrl+k>golden<enter>";
const REWIND = ["<ctrl+k>rewind conv<enter>", "keep the filter<enter>"];

it("asks nothing about going back once another thread is open, or something is written", async () => {
  const test = held("canRewind");
  await test.play(MEMBER, ...REWIND);
  expect(test.asked()).toBe(1);
  await test.play(GOLDEN);
  await test.answer();
  expect(test.app.isFree()).toBe(true);
  expect(test.screen.text()).toContain("Not rewound, you had gone on. ^K “Rewind” asks again.");
  await test.play(MEMBER, ...REWIND, "1 more thing");
  await test.answer();
  expect(test.app.isFree()).toBe(true);
  expect(test.screen.text()).toContain("❯ 1 more thing");
  expect(test.screen.text()).toContain("The filter is a form now");
});

it("still asks whoever waits", async () => {
  const test = held("canRewind");
  await test.play(MEMBER, ...REWIND);
  await test.answer();
  expect(test.screen.text()).toContain("This message and its answer leave the thread.");
});

it.each([
  ["rewind", [...REWIND, "1"], "is back there"],
  ["fork", ["<ctrl+k>fork thread<enter>"], "The fork of “Move member"],
] as const)(
  "a late answer to %s leaves the thread alone that was opened meanwhile",
  async (name, keys, words) => {
    const test = held(name);
    await test.play(MEMBER, ...keys);
    expect(test.asked()).toBe(1);
    await test.play(GOLDEN);
    const there = test.app.openKey();
    await test.answer();
    expect(test.app.openKey()).toBe(there);
    expect(test.screen.text()).toContain(words);
  },
);

it("a merge back that comes late leaves the thread alone, too", async () => {
  const test = held("mergeBack");
  await test.play(MEMBER, "<ctrl+k>fork thread<enter>", "<ctrl+k>merge back<enter>");
  expect(test.asked()).toBe(1);
  await test.play(GOLDEN, "half a sentence");
  const there = test.app.openKey();
  await test.answer();
  expect(test.app.openKey()).toBe(there);
  expect(test.screen.text()).toContain("half a sentence");
  expect(test.screen.text()).toContain("is merged back");
});
