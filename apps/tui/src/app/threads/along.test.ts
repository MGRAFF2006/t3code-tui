/** Where the bar of the list stands after a thread, and what is found from there. */
import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import { readableTitle } from "../../client/title.ts";
import { key } from "../../ui/testing.ts";
import { createTestApp } from "../testing.ts";

const bar = (test: ReturnType<typeof createTestApp>) =>
  test.screen.text().match(/^▎.*$/mu)?.[0] ?? "";

it.each([
  [80, 24],
  [140, 40],
] as const)(
  "stands on the thread that was left, without a frame between the keys (%i × %i)",
  async (...size) => {
    const test = createTestApp({ size });
    await test.play("g");
    const [first, , other] = test.app.listed();
    test.app.openThread(other!.ref);
    // A page over it, and out again, all before anything is drawn.
    test.screen.send(key("escape"));
    test.screen.send(key("escape"));
    test.screen.send(key("escape"));
    expect(test.app.page().places()).toContain("list");
    expect(test.app.target()?.key).toBe(other!.key);
    test.screen.send(key("j"));
    expect(test.app.target()?.key).not.toBe(first!.key);
    test.screen.send(key("k"));
    await test.pass(0);
    expect(bar(test)).toContain(other!.title.slice(0, 12));
  },
);

it("stands there also when that thread was open already", async () => {
  const test = createTestApp({ size: [80, 24] });
  await test.play("<ctrl+k>golden<enter>", "<escape>", "<escape>", "g");
  expect(bar(test)).not.toContain("Golden");
  await test.play("<ctrl+k>golden<enter>", "<escape>", "<escape>");
  expect(bar(test)).toContain("Golden");
});

it("stands on the closed part of a settled thread, where s settles nothing", async () => {
  const test = createTestApp({ size: [80, 24] });
  await test.pass(0);
  const row = test.app.overview().threads.find(({ shelf }) => shelf === "settled")!;
  test.app.openThread(row.ref);
  await test.play("<escape>", "<escape>");
  expect(test.screen.text()).toMatch(/▎ ?▸ Settled/u);
  expect(test.app.target()).toBe(null);
});

it("ticks with Space once one is ticked, and turns the page otherwise", async () => {
  const test = createTestApp({ size: [80, 24] });
  await test.play("g", "v", "<space>", "<space>");
  expect(test.screen.text()).toContain("3 threads ticked");
});

it("takes what was said away with the next key", async () => {
  const test = createTestApp({ size: [80, 24] });
  test.app.say("Allowed once.");
  await test.pass(0);
  expect(test.screen.row(23)).toContain("Allowed once.");
  await test.play("j");
  expect(test.screen.row(23)).toContain("↑↓ move");
});

it.each([
  ["theme", "Colours"],
  ["settle all", "Tick several threads"],
  ["snoozed", "Snoozed threads"],
])("^K finds something for “%s”: %s", async (typed, name) => {
  const test = createTestApp({ size: [80, 24] });
  await test.play(`<ctrl+k>${typed}`);
  expect(bar(test)).toContain(name);
});

it("^K leads to the snoozed threads and opens them", async () => {
  const test = createTestApp({ size: [80, 30] });
  await test.play("<ctrl+k>golden<enter>", "<escape>", "<ctrl+k>snoozed<enter>");
  expect(bar(test)).toMatch(/▾ Snoozed \d/u);
});

it("what cannot be done stands before the same for something bigger, and Enter says why", async () => {
  const client = createFakeClient();
  const all = client.overview.get();
  const working = all.threads.find(({ status }) => status === "working")!;
  const overview = createSignal({ ...all, threads: [working] });
  const test = createTestApp({ client: { ...client, overview }, size: [80, 24] });
  await test.play("<up>", "<down>", "<ctrl+k>archive");
  expect(bar(test)).toContain("Archive thread");
  await test.play("<enter>");
  expect(test.screen.text()).not.toMatch(/Archive .*\?/u);
});

it.each([
  ["Fix [the timer](https://t3.codes/a_(b)) now", "Fix the timer now"],
  ["Look at [#12](https://github.com/x/y", "Look at #12"],
  ["Why is list[0](x) wrong", "Why is list[0](x) wrong"],
  ["[ ] a box (yes)", "[ ] a box (yes)"],
])("reads a title with a link: %s", (title, read) => {
  expect(readableTitle(title)).toBe(read);
});
