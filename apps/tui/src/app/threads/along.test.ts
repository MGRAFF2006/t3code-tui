/** Where the bar of the list stands after a thread, and what is found from there. */
import { describe, expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import { readableTitle } from "../../client/title.ts";
import { stateOf } from "./state.ts";
import { key, mouse } from "../../ui/testing.ts";
import { loadMatching } from "../matching.ts";
import { intoColumns } from "../keys/sheet.ts";
import { createTestApp } from "../testing.ts";

/** The bar where the keys are. A sheet stands below the row it is about, which has one too. */
const bar = (test: ReturnType<typeof createTestApp>) =>
  test.screen
    .text()
    .split("\n")
    .findLast((line) => line.startsWith("▎")) ?? "";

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
  [
    '<review_comment sectionId="working" filePath="src/timer.ts" startIndex="3"> Why? ```diff +a',
    "Why?",
  ],
  ['<review_comment sectionId="working" filePath="src/timer.ts" start…', "Comment on timer.ts"],
  ['<review_comment sectionId="working" sectionTi…', "Comments on changes"],
])("reads a title with a link or a comment: %s", (title, read) => {
  expect(readableTitle(title)).toBe(read);
});

/** Both machines are there. */
const connected = async (columns: number, rows: number) => {
  const client = createFakeClient();
  for (const { environmentId } of client.overview.get().hosts) client.retry(environmentId);
  const test = createTestApp({ client, size: [columns, rows] });
  await test.pass(5_000);
  const settled = () =>
    test.app.overview().threads.filter(({ shelf }) => shelf === "settled").length;
  return { test, settled, begun: settled() };
};

describe("a second s never takes back the first", () => {
  it.each([true, false])(
    "the bar goes to the next thread, with Settled open: %s",
    async (isOpen) => {
      const { test, settled, begun } = await connected(80, 40);
      if (isOpen) await test.play("<ctrl+k>settled threads<enter>");
      test.app.openThread(test.app.listed().find(({ title }) => title.startsWith("Plan the"))!.ref);
      await test.play("<escape>", "<escape>");
      const rows = test.app.listed();
      const at = rows.findIndex(({ key }) => key === test.app.target()!.key);
      await test.play("s");
      expect(settled()).toBe(begun + 1);
      expect(test.app.target()?.key).toBe(rows[at + 1]!.key);
      await test.play("s");
      expect(settled()).toBe(begun + 2);
    },
  );

  it("nor among the settled ones", async () => {
    const { test } = await connected(80, 60);
    await test.play("<ctrl+k>settled threads<enter>", "<down>");
    const first = test.app.target()!;
    await test.play("s");
    expect(test.app.rowOf(first.ref)?.shelf).toBe("active");
    await test.play("s");
    expect(test.app.rowOf(first.ref)?.shelf).toBe("active");
  });
});

it("a thread with a message that waits here says so while its machine is away", () => {
  const test = createTestApp({ size: [80, 24] });
  const overview = test.app.overview();
  const away = overview.threads.find((row) => stateOf(row, overview).words === "Offline")!;
  expect(stateOf({ ...away, waitsHere: true }, overview).words).toBe("Not sent yet");
});

it("the empty pane says what Enter does, with the title that is cut in the list", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play("g");
  const { title } = test.app.target()!;
  expect(test.screen.text()).toContain(`Enter opens “${title}”`);
  await test.play("<up>");
  expect(test.screen.text()).toContain("Enter opens or closes this part");
});

it("no project is cut while there is room behind the titles", async () => {
  const { test } = await connected(104, 24);
  expect(test.screen.text()).toContain("judo-club-site @homelab-dev");
});

it("? has no heading alone at the end of a column", () => {
  for (const columns of [1, 2, 3])
    for (let before = 1; before < 40; before += 1) {
      const keys = (count: number) => Array.from({ length: count }, () => ({}));
      const all = ["Reading", ...keys(before), "Everywhere", ...keys(12)];
      const { rows, placed } = intoColumns(all, columns);
      expect(placed.filter((entry) => entry !== undefined)).toEqual(all);
      expect(placed.length).toBeLessThanOrEqual(rows * columns);
      expect((placed.indexOf("Everywhere") + 1) % rows).not.toBe(0);
    }
});

it.each([
  [120, 40],
  [80, 24],
] as const)("the bar stays on the thread a menu is about (%i × %i)", async (...size) => {
  const test = createTestApp({ size });
  await test.play("<ctrl+k>golden<enter>", "<escape>", "<escape>", "g");
  const { title } = test.app.target()!;
  expect(title).not.toContain("Golden");
  for (const menu of ["m", "z", "r"]) {
    await test.play(menu);
    expect(test.app.isFree()).toBe(false);
    const bars = test.screen
      .text()
      .split("\n")
      .filter((line) => line.startsWith("▎"));
    expect(bars.join()).toContain(title.slice(0, 12));
    expect(bars.join()).not.toContain("Golden");
    await test.play("<escape>");
  }
});

it("the border of the list goes along with the mouse, and its place is kept", async () => {
  const test = createTestApp({ size: [140, 40] });
  await test.pass(0);
  const border = () => test.screen.row(5).indexOf("│");
  const from = border();
  test.screen.send(mouse("press", from, 5), mouse("drag", from + 9, 7));
  expect(border()).toBe(from + 9);
  expect(test.settings().listWidth).toBe(null);
  test.screen.send(
    mouse("drag", 139, 7),
    mouse("drag", from + 4, 7),
    mouse("release", from + 4, 7),
  );
  expect(border()).toBe(from + 4);
  expect(test.settings().listWidth).toBe(from + 4);
});

it("^K puts the thread whose name has the letters that were typed before what only sounds like them", async () => {
  await loadMatching();
  const test = createTestApp({ size: [80, 24] });
  await test.play("<ctrl+k>Grö");
  expect(bar(test)).toContain("Größere Anzeige");
});

it("says how the hidden list comes back from where the keys are then", async () => {
  const test = createTestApp({ size: [130, 34] });
  await test.play("<ctrl+k>golden<enter>");
  test.app.toList();
  await test.play("w");
  expect(test.screen.row(33)).toContain("Esc goes to it, and w there brings it back.");
  await test.play("<escape>", "<escape>", "w");
  expect(test.settings().listHidden).toBe(false);
});
