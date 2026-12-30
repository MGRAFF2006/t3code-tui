/** What an answer does that comes when the person is somewhere else already. */
import { expect, it } from "vite-plus/test";
import { createFakeClient, type FakeClient } from "../../client/fake.ts";
import { createTestApp } from "../testing.ts";

type Name =
  | "settle"
  | "archiveThread"
  | "deleteThread"
  | "snooze"
  | "snoozeChoices"
  | "setTags"
  | "setTagFilter";

/** The machine answers this only when it is let go, one call after the other. */
function held(name: Name) {
  const client = createFakeClient();
  const waiting: Array<() => void> = [];
  const real = client[name] as (...given: ReadonlyArray<unknown>) => Promise<unknown>;
  const slow = async (...given: ReadonlyArray<unknown>) => {
    await new Promise<void>((resolve) => waiting.push(resolve));
    return real(...given);
  };
  const test = createTestApp({ client: { ...client, [name]: slow } as FakeClient });
  const answer = async () => {
    waiting.shift()!();
    await test.pass(1);
  };
  const at = () => {
    const ref = test.app.page().thread?.();
    return `${test.app.page().places().includes("list") ? "list: " : ""}${ref ? test.app.rowOf(ref)?.title : ""}`;
  };
  const to = async (title: string) => {
    for (let row = 0; row < 30 && !at().includes(title); row += 1) await test.play("<down>");
  };
  return { ...test, to, answer, at, asked: () => waiting.length };
}
const MEMBER = "<ctrl+k>member<enter>";
const GOLDEN = "<ctrl+k>golden<enter>";

it.each([
  ["settle", "<ctrl+k>settle thread<enter>"],
  ["archiveThread", "<ctrl+k>archive thread<enter>"],
  ["deleteThread", "<ctrl+k>delete thread<enter>y"],
] as const)(
  "an answer to %s leaves the thread alone that was opened meanwhile",
  async (name, keys) => {
    const test = held(name);
    await test.play(MEMBER, keys);
    expect(test.asked()).toBe(1);
    await test.play(GOLDEN, "half a sentence");
    const there = test.at();
    expect(there).toContain("Golden");
    await test.answer();
    expect(test.at()).toBe(there);
    expect(test.screen.text()).toContain("half a sentence");
  },
);

it("goes on by itself for whoever waits, and not for whoever writes on in the thread", async () => {
  const waits = held("settle");
  await waits.play(MEMBER, "<ctrl+k>settle thread<enter>");
  await waits.answer();
  expect(waits.at()).not.toContain("Move member");
  const writes = held("settle");
  await writes.play(MEMBER, "<ctrl+k>settle thread<enter>", "one more thing");
  await writes.answer();
  expect(writes.at()).toContain("Move member");
  expect(writes.screen.text()).toContain("one more thing");
});

it("a refusal that comes late names its thread and leaves the bar where it was put", async () => {
  const test = held("settle");
  test.client.fake.failNext("settle", "It is asleep.");
  await test.to("Golden");
  await test.play("s", "<home>");
  const there = test.at();
  await test.answer();
  expect(test.screen.text()).toContain("It is asleep.");
  expect(test.at()).toBe(there);
});

