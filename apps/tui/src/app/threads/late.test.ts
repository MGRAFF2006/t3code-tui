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

it("times to snooze that come late do not open over another thread", async () => {
  const test = held("snoozeChoices");
  await test.play(MEMBER, "<ctrl+k>snooze thread<enter>", GOLDEN);
  await test.answer();
  expect(test.app.isFree()).toBe(true);
  expect(test.screen.text()).toContain(
    "“Snooze Move member list to ser…” came late.   ^R opens it",
  );
  await test.play("1");
  expect(
    test.app
      .overview()
      .threads.some(({ title, shelf }) => title.startsWith("Move member") && shelf === "snoozed"),
  ).toBe(false);
});

it("nor in the list, once the bar stands on another row", async () => {
  const test = held("snoozeChoices");
  await test.to("Golden");
  await test.play("z", "<down>");
  await test.answer();
  expect(test.app.isFree()).toBe(true);
  await test.play("<up>", "z");
  await test.answer();
  expect(test.app.isFree()).toBe(false);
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

it("two tags put on quickly are both there, whatever comes first", async () => {
  const test = held("setTags");
  await test.play(MEMBER, "<ctrl+k>tags<enter>", "urgent<enter>", "<ctrl+u>later<enter>");
  const tags = () => test.app.rowOf(test.app.page().thread!()!)!.tags;
  // Both are ticked while the machine has not said anything.
  await test.play("<ctrl+u>");
  expect(test.screen.text()).toMatch(/✓ urgent/u);
  expect(test.screen.text()).toMatch(/✓ later/u);
  // The second waits for the first.
  expect(test.asked()).toBe(1);
  await test.answer();
  await test.answer();
  expect(tags()).toEqual(expect.arrayContaining(["urgent", "later"]));
  // Off and on again at once ends on.
  await test.play("later<enter><enter>");
  await test.answer();
  await test.answer();
  expect(tags()).toContain("urgent");
  expect(tags()).toContain("later");
});

it("a tag that the machine refuses is not ticked any more", async () => {
  const test = held("setTags");
  test.client.fake.failNext("setTags", "It is full.");
  await test.play(MEMBER, "<ctrl+k>tags<enter>", "urgent<enter>");
  await test.answer();
  expect(test.screen.text()).toContain("It is full.");
  await test.play("<ctrl+u>");
  expect(test.screen.text()).not.toMatch(/✓ urgent/u);
});

it("tags hidden quickly are all hidden", async () => {
  const test = held("setTagFilter");
  await test.play("<ctrl+k>hide threads by tag<enter>");
  const { environmentId } = test.app.overview().hosts.find(({ phase }) => phase === "connected")!;
  const filter = test.client.tagFilter(environmentId);
  expect(filter.get().hidden).toEqual([]);
  const [first, second] = filter.get().known;
  await test.play("<down><enter>", "<down><enter>");
  expect(test.asked()).toBe(1);
  await test.answer();
  await test.answer();
  expect(filter.get()).toMatchObject({ on: true, hidden: [first, second] });
});
