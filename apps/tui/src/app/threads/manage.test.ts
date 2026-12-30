import { expect, it, vi } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import type { ThreadRow } from "../../client/types.ts";
import { createTestApp } from "../testing.ts";
import { asMarkdown } from "./export.ts";

type Test = ReturnType<typeof createTestApp>;
const row = (test: Test, title: string) =>
  test.app.overview().threads.find((each) => each.title.startsWith(title));

it("groups ticked threads, closes the group without hiding who waits, and takes it apart again", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<down><down>vv", "m<wait>group<enter>Verein<enter>");
  expect(test.screen.text()).toContain("▾ Verein");
  await test.play("<home><down><down><enter>");
  expect(test.screen.text()).toContain("▸ Verein  2 threads, 2 need you");
  await test.play("m<wait>ungroup its<enter>");
  expect(test.screen.text()).not.toContain("Verein  ");
  await test.play("<ctrl+z>");
  expect(row(test, "Which date")?.group?.name).toBe("Verein");
});

it("archives a thread, finds it among the archived ones and brings it back", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "<ctrl+k>archive thread<enter>");
  expect(row(test, "Move member")).toBeUndefined();
  await test.play("<ctrl+k>archived threads<enter>");
  expect(test.screen.text()).toContain("Move member list");
  await test.play("<enter>");
  expect(row(test, "Move member")?.shelf).toBe("active");
});

it("deletes only after it was asked for, and offers the archive instead", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "<ctrl+k>delete thread<enter>");
  expect(test.screen.text()).toContain("gone for good");
  await test.play("n");
  expect(row(test, "Move member")).toBeDefined();
  await test.play("<ctrl+k>delete thread<enter>y");
  expect(row(test, "Move member")).toBeUndefined();
});

it("finds threads by the tags that were put on them", async () => {
  const test = createTestApp();
  await test.play("<end>m<wait>tags<enter>", "urgent<enter><escape>");
  await test.play("f#urgent");
  expect(test.screen.text()).toContain("1 of ");
});

it("writes a conversation as Markdown, from its first message on", async () => {
  const test = createTestApp();
  const thread = row(test, "Move member")!;
  const text = asMarkdown(thread, test.client.open(thread.ref).get().entries);
  expect(text).toMatch(/^# Move member list to server rendering\n/u);
  expect(text).toMatch(/## You, 20\d\d-[\s\S]+Render the member list[\s\S]+## Agent/u);
});

it("asks before it settles a thread whose subagent still works", async () => {
  const client = createFakeClient();
  const overview = createSignal({
    ...client.overview.get(),
    threads: client.overview
      .get()
      .threads.map((each) =>
        each.title.startsWith("Move member") ? { ...each, status: "waiting" as const } : each,
      ),
  });
  const settle = vi.spyOn(client, "settle");
  const test = createTestApp({ client: { ...client, overview } });
  await test.play("<ctrl+k>member<enter><escape>s");
  expect(test.screen.text()).toContain("Something still works here");
  await test.play("n");
  expect(settle).not.toHaveBeenCalled();
});

it("snoozes until a time that was typed", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter><escape>z", "5", "bald<enter>");
  expect(test.screen.text()).toContain("Write it like 3h");
  await test.play("<ctrl+u>2 days<enter>");
  expect(row(test, "Move member")?.shelf).toBe("snoozed");
});

it("starts a thread in a group", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play(
    "<down><down>vv",
    "m<wait>group<enter>Verein<enter>",
    "<home><down><down>m<wait>new thread in<enter>",
  );
  expect(test.screen.text()).toMatch(/Group +Verein/u);
  await test.play("Look around<enter>");
  await test.pass(0);
  expect(row(test, "Look around")?.group?.name).toBe("Verein");
});

it("with access that may only read, what changes something is dim and says why, in the list and on the pages", async () => {
  const client = createFakeClient();
  for (const { environmentId } of client.overview.get().hosts)
    client.fake.allow(environmentId, ["orchestration:read"]);
  const test = createTestApp({ client, size: [120, 40] });
  const last = () => test.screen.row(39);
  await test.play("<home>s");
  expect(last()).toContain("You may only read on");
  await test.play("<ctrl+k>pin thread<enter>");
  expect(last()).toContain("You may only read on");
  await test.play("<ctrl+n>Hello<enter>");
  expect(last()).toContain("Your text stays here.");
  expect(test.screen.text()).toContain("Hello");
  await test.play("<ctrl+k>projects<enter><home>x");
  expect(last()).toContain("You may only read on");
  expect(test.app.isFree()).toBe(true);
  await test.play("<ctrl+k>environments<enter><home>m");
  expect(test.screen.text()).toMatch(/Update T3 Code there .*You may only read on/u);
  // What only this terminal knows stays possible.
  expect(test.screen.text()).toMatch(/Remove it from this terminal +x/u);
});

it("asks only before what the settings name, and always before several are deleted", async () => {
  const test = createTestApp({ settings: { askBefore: ["archive"] } });
  await test.play("<ctrl+k>member<enter>", "<ctrl+k>archive thread<enter>");
  expect(test.screen.text()).toContain("Archive Move member");
  await test.play("n");
  expect(row(test, "Move member")).toBeDefined();
  await test.play("<ctrl+k>delete thread<enter>");
  expect(row(test, "Move member")).toBeUndefined();
  expect(test.app.isFree()).toBe(true);
  const before = test.app.overview().threads.length;
  await test.play("<home>vv", "<ctrl+k>delete thread<enter>");
  expect(test.app.isFree()).toBe(false);
  expect(test.app.overview().threads).toHaveLength(before);
});

it("quits at the second press where a setting wants two, and another key takes the first one back", async () => {
  const test = createTestApp({ settings: { quits: "twice" } });
  await test.play("<ctrl+q>");
  expect(test.screen.text()).toContain("^Q again quits");
  await test.play("<down><ctrl+q>");
  expect(test.hasQuit()).toBe(false);
  await test.play("<ctrl+q>");
  expect(test.hasQuit()).toBe(true);
});

it("moves a whole group among the groups, and gives it a colour for the other apps", async () => {
  const client = createFakeClient();
  const active = client.overview
    .get()
    .threads.filter(({ shelf, pinned }) => shelf === "active" && !pinned);
  await client.setGroup([active[1]!.ref, active[2]!.ref], { name: "Verein" });
  const test = createTestApp({ client, size: [100, 30] });
  const order = () => [
    ...new Set(test.app.overview().threads.flatMap(({ group }) => (group ? [group.name] : []))),
  ];
  const marked = () => test.screen.text().split("\n")[test.screen.find("▎")!.y]!;
  while (!marked().includes("▾ Verein")) await test.play("<down>");
  await test.play("<shift+down>");
  expect(test.screen.row(29)).toContain("It is the only group here");
  await client.setGroup([active[4]!.ref], { name: "Zuhause" });
  await test.pass(3_000);
  expect(order()).toEqual(["Verein", "Zuhause"]);
  while (!marked().includes("▾ Zuhause")) await test.play("<down>");
  for (let step = 0; step < 4 && order()[0] === "Verein"; step += 1) await test.play("<shift+up>");
  expect(order()).toEqual(["Zuhause", "Verein"]);
  expect(marked()).toContain("▾ Zuhause");
  await test.pass(3_000);
  await test.play("m", "colour of<enter>", "teal<enter>");
  expect(
    test.app.overview().threads.find(({ group }) => group?.name === "Zuhause")?.group?.color,
  ).toBe("teal");
});

it("asks before archiving closes a terminal, by its name, and does not promise it back", async () => {
  const client = createFakeClient();
  const thread = client.overview
    .get()
    .threads.find(({ title }) => title.startsWith("Move member"))!;
  const shell = {
    ref: thread.ref,
    id: "term-1",
    label: "sleep 777",
    folder: "/",
    running: true,
    ended: false,
    updatedAt: 0,
  };
  const terminals = createSignal({ terminals: [shell] });
  const test = createTestApp({ client: { ...client, terminals }, size: [100, 30] });
  await test.play("<ctrl+k>member<enter>", "<ctrl+k>archive thread<enter>");
  expect(test.screen.text()).toMatch(/“sleep 777” runs in a terminal of this\s+thread/u);
  await test.play("n");
  expect(test.app.rowOf(thread.ref)?.shelf).toBe("active");
  // One that only waits loses its text too.
  terminals.set({ terminals: [{ ...shell, label: "Terminal 1", running: false }] });
  await test.play("<ctrl+k>archive thread<enter>");
  expect(test.screen.text()).toMatch(/The terminal “Terminal 1” of this thread is open/u);
  await test.play("y");
  expect(test.app.rowOf(thread.ref)).toBe(null);
  expect(test.screen.text()).toContain("^Z brings it back without its terminals");
  await test.play("<ctrl+z>");
  expect(test.app.rowOf(thread.ref)?.shelf).toBe("active");
  expect(test.screen.text()).toMatch(/“Move member.*” is back, without its terminals\./u);
  // An ended shell is no reason to ask, and then everything does come back.
  terminals.set({ terminals: [{ ...shell, running: false, ended: true }] });
  await test.play("<ctrl+k>archive thread<enter>");
  expect(test.app.rowOf(thread.ref)).toBe(null);
  expect(test.screen.text()).toContain("^Z undoes");
});

it("names the terminals of all ticked threads, and deleting leads to the same question", async () => {
  const client = createFakeClient();
  const [one, two] = client.overview.get().threads.filter((row) => row.runningSince === null);
  const shell = (row: ThreadRow, label: string, running: boolean) => ({
    ref: row.ref,
    id: label,
    label,
    folder: "/",
    running,
    ended: false,
    updatedAt: 0,
  });
  const terminals = createSignal({
    terminals: [
      shell(one!, "vite", true),
      shell(two!, "sleep 9", true),
      shell(two!, "Terminal 2", false),
    ],
  });
  const test = createTestApp({ client: { ...client, terminals }, size: [100, 30] });
  const tick = async (wanted: ThreadRow) => {
    await test.play("<home>");
    for (let at = 0; at < 20 && test.app.target()?.key !== wanted.key; at += 1)
      await test.play("<down>");
    await test.play("v");
  };
  await tick(one!);
  await tick(two!);
  await test.play("<ctrl+k>archive thread<enter>");
  const asked = test.screen.text().replace(/\s+/gu, " ");
  expect(asked).toContain("“vite” and “sleep 9” run in terminals of these threads.");
  expect(asked).toContain("1 other terminal is open there.");
  await test.play("n", "<ctrl+k>delete thread<enter>", "a");
  expect(test.screen.text()).toContain("Archive 2 threads?");
  await test.play("y");
  await test.pass(100);
  expect(test.screen.text()).toContain(
    "2 threads archived. ^Z brings them back without their terminals",
  );
  await test.play("<ctrl+z>");
  await test.pass(100);
  expect(test.screen.text()).toContain("2 threads are back, without their terminals.");
});

it("asks also when only this program knows yet that somebody typed into a terminal", async () => {
  const client = createFakeClient();
  const none = createSignal({ terminals: [] as const });
  const test = createTestApp({ client: { ...client, terminals: none }, size: [100, 30] });
  await test.play("<ctrl+k>member<enter>", "<ctrl+t>");
  await test.pass(0);
  await test.play("pnpm test<enter>");
  await test.play("<ctrl+t><escape>", "<ctrl+k>archive thread<enter>");
  expect(test.screen.text()).toContain("was used just now");
});

it("begins a new filter in place of the one that stayed on, and names the row under the bar", async () => {
  const test = createTestApp({ size: [160, 40] });
  await test.play("/", "penalt", "<tab>", "/", "golden");
  expect(test.screen.text()).toContain("❯ golden");
  expect(test.screen.text()).not.toContain("penaltgolden");
  await test.play("<tab>", "<ctrl+n>", "Look around<enter>");
  await test.pass(0);
  expect(row(test, "Look around")).toBeDefined();
  // The new thread is on the screen, and the filter hides its row.
  expect(test.screen.text().split("\n").at(-2)).toMatch(/fix\/golden-score/u);
});

it("names the servers a thread started among its details, and opens them", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play("<ctrl+k>golden<enter>");
  const ref = test.app.page().thread!()!;
  const previews = test.client.previews(ref);
  const mine = previews.get().servers.filter((server) => server.mine);
  expect(mine.length).toBeGreaterThan(0);
  await test.play("<ctrl+k>thread details<enter>", "servers");
  expect(test.screen.text()).toMatch(new RegExp(`Servers.*port ${mine[0]!.port}`, "u"));
  await test.play("<enter>");
  await test.pass(500);
  expect(test.screen.copied.at(-1)).toContain(`:${mine[0]!.port}`);
});

it("ungroups all of a group, also those that are pinned or settled, and brings them back", async () => {
  const client = createFakeClient();
  const free = client.overview
    .get()
    .threads.filter(({ shelf, pinned }) => shelf === "active" && !pinned);
  const [one, two, three] = free.slice(1);
  await client.setGroup([one!.ref, two!.ref, three!.ref], { name: "Verein" });
  await client.pin(one!.ref, true);
  const members = () =>
    client.overview.get().threads.filter(({ group }) => group?.name === "Verein").length;
  const test = createTestApp({ client, size: [100, 34] });
  for (let row = 0; row < 12 && !test.app.page().marked?.()?.includes("group"); row += 1)
    await test.play("<down>");
  await test.play("m<wait>ungroup its<enter>");
  expect(members()).toBe(0);
  await test.play("<ctrl+z>");
  expect(members()).toBe(3);
});

it("counts a single ticked thread as one", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+k>member<enter><escape><escape>", "v", "m<wait>pin<enter>");
  expect(test.screen.text()).toContain("1 thread pinned.");
});
