import { describe, expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import { askAboutClear } from "./in-clear.ts";
import { askWhenListed } from "../preferences/symbols.ts";
import { createTestApp } from "../testing.ts";
import { createConnectPage } from "./page.ts";
import { soon } from "../testing-soon.ts";

const away = (how: "answers" | "silent", size: [number, number] = [80, 24]) => {
  const client = createFakeClient({ away: how });
  const test = createTestApp({ client, size, fromTop: false });
  const text = () => test.screen.text();
  const marked = () => text().split("\n")[test.screen.find("▎")!.y]!;
  /** A setup goes on in steps of its own. */
  const settled = async () => {
    for (let step = 0; step < 6; step += 1) await test.pass(500);
  };
  return { test, client, text, marked, settled };
};

it("with nothing open, Enter alone leads to the machine with the work, and its line goes away", async () => {
  const { test, text, marked, settled } = away("answers");
  askWhenListed(test.app);
  await test.pass(0);
  expect(text()).toContain("Nothing is open here.");
  expect(text()).toContain("Is your work on another machine?");
  expect(marked()).toMatch(/homelab-dev +laptop knows it/u);
  expect(text()).toMatch(/judo-pi +in your SSH settings/u);
  await test.play("<enter>");
  await settled();
  expect(text()).toMatch(/homelab-dev is connected\. 2 need you\./u);
  expect(test.screen.row(0)).toContain("homelab-dev, laptop");
  expect(text()).not.toContain("is not connected");
  // The list begins at its top. Who waits says the title.
  expect(marked()).toContain("Größere Anzeige");
  // Nothing covers the list before a thread was opened.
  await test.pass(20_000);
  expect(test.app.isFree()).toBe(true);
});

it("a machine that a connected one knows has a line above the rows, until it is left out", async () => {
  const { test, text } = away("answers");
  await test.play("<ctrl+k>new thread<enter>Look around<enter>");
  await test.pass(0);
  await test.play("<escape><escape>");
  expect(text()).toMatch(/○ homelab-dev is not connected +a connect it/u);
  expect(test.app.target()).not.toBe(null);
  await test.play("<ctrl+k>leave homelab<enter>");
  expect(text()).not.toMatch(/○ homelab-dev is not connected/u);
  await test.play("<ctrl+k>environments<enter><end><up>");
  expect(text()).toContain("Name homelab-dev again");
  await test.play("<enter><escape>");
  expect(text()).toMatch(/○ homelab-dev is not connected/u);
});

it("says what failed, and goes from T3 to SSH only when somebody wants that", async () => {
  const { test, text, settled } = away("silent");
  await test.play("a", "<enter>");
  await settled();
  expect(text()).toContain("homelab-dev could not be connected");
  expect(text()).toContain("does not answer from");
  expect(text()).toMatch(/1 +Go through SSH/u);
  await test.play("1");
  await settled();
  expect(text()).toContain("homelab-dev is connected.");
});

it("starts or installs nothing on another machine without a yes", async () => {
  const { test, text, settled } = away("answers");
  await test.play("a", "judo<enter>");
  await settled();
  expect(text()).toContain("Start T3 on judo-pi?");
  await test.play("<escape>");
  await settled();
  expect(text()).toContain("Stopped connecting to judo-pi.");
  await test.play("a", "user@new-pi<enter>");
  await settled();
  expect(text()).toContain("Install T3 on new-pi?");
  await test.play("y");
  await settled();
  expect(text()).toContain("is connected.");
});

it("asks whether T3 may start there only while somebody waits for it", async () => {
  const { test, client, text, settled } = away("answers");
  client.fake.latency(20);
  await test.play("a", "judo<enter>", "?<escape>");
  await soon(async () => {
    await settled();
    expect(text()).toContain("T3 Code does not run on judo-pi. Connect it again to start it.");
  });
  expect(text()).not.toContain("Start T3 on judo-pi?");
});

it("Esc ends the search for a machine, and its failure takes no keys from somebody who went on", async () => {
  const { test, client, text, settled } = away("silent");
  client.fake.latency(20);
  await test.play("<enter>");
  expect(text()).toMatch(/○ homelab-dev is connecting, 0s +Esc stops it/u);
  await test.play("<escape>");
  await test.pass(0);
  expect(text()).toContain("Stopped connecting to homelab-dev.");
  await test.play("a", "<enter>");
  await test.pass(500);
  await test.play("<down>");
  await soon(async () => {
    await settled();
    expect(text()).toContain("could not be connected");
  });
  expect(test.app.isFree()).toBe(true);
  expect(text()).toContain("homelab-dev could not be connected.   ^R says why");
  await test.play("<ctrl+r>");
  expect(text()).toMatch(/1 +Go through SSH/u);
});

it("keeps the bar on the best machine when that is known a moment after the others", async () => {
  const client = createFakeClient({ away: "answers" });
  const all = client.knownMachines();
  const { machines } = all.get();
  const state = createSignal({ ...all.get(), loading: true, machines: machines.slice(1) });
  const test = createTestApp({
    client: { ...client, knownMachines: () => ({ ...all, ...state }) },
    size: [80, 24],
    fromTop: false,
  });
  const marked = () => test.screen.text().split("\n")[test.screen.find("▎")!.y]!;
  await test.pass(0);
  // With only SSH hosts known, the first of them is where the work may be.
  expect(marked()).toContain("judo-pi");
  await test.play("a");
  expect(marked()).toContain("judo-pi");
  state.set({ ...state.get(), loading: false, machines: [...machines] });
  await test.pass(0);
  expect(marked()).toContain("homelab-dev");
  await test.play("<escape>");
  expect(marked()).toContain("homelab-dev");
});

it("the page of the first start leads to another machine, and goes away once that is there", async () => {
  const { test, text, settled } = away("answers");
  test.app.push(createConnectPage(test.app, "T3 Code does not run on this machine."));
  await test.play("3");
  expect(text()).toMatch(/homelab-dev +laptop knows it/u);
  await test.play("<enter>");
  await settled();
  expect(test.app.page().key).toBe("threads");
});

describe("screens", () => {
  it.each([
    [80, 24],
    [60, 15],
    [120, 40],
  ] as const)("at %ix%i", async (columns, rows) => {
    const stored = (test: ReturnType<typeof createTestApp>, name: string) =>
      expect(test.screen.snapshot()).toMatchFileSnapshot(
        `./screens/${name}-${columns}x${rows}.txt`,
      );
    const { test, settled } = away("silent", [columns, rows]);
    await test.pass(0);
    await stored(test, "first");
    await test.play("a");
    await stored(test, "sheet");
    await test.play("<enter>");
    await settled();
    await stored(test, "failed");
    await test.play("<escape>");
    await test.play("<ctrl+n>Look around<enter>");
    await test.pass(0);
    await test.play("<escape><escape>");
    await stored(test, "line");
  });
});

it("offers once to move a machine off plain http that was connected over SSH, and says what it leaves out", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client, settings: { symbols: "plain" }, size: [100, 30] });
  const text = () => test.screen.text();
  // Nothing may need the person: then the question waits.
  const { environmentId } = client.overview.get().hosts[0]!;
  client.fake.inClear(environmentId, "homelab-dev");
  await test.play("<ctrl+k>environments<enter><enter>");
  expect(text()).toContain("In plain text   others in that network can read along");
  client.fake.failNext("known.toTunnel", "SSH did not let this computer in.");
  await test.play("<down><down><enter>");
  expect(text()).toContain("Use homelab-dev through SSH?");
  await test.play("y");
  expect(text()).toContain("SSH did not let this computer in.");
  expect(text()).toContain("In plain text");
  await test.play("<enter>", "y");
  expect(text()).toContain("homelab-dev is used through SSH now.");
  expect(text()).not.toContain("In plain text");
});

it("asks about plain http by itself in a calm moment, and only once", async () => {
  const { test, client, text, settled } = away("answers", [100, 30]);
  await test.play("<ctrl+k>new thread<enter>Look around<enter>", "<escape><escape>");
  const [host] = client.overview.get().hosts;
  client.fake.inClear(host!.environmentId, host!.label);
  askAboutClear(test.app);
  await test.pass(2_000);
  expect(test.app.isFree()).toBe(true);
  await settled();
  await test.pass(20_000);
  expect(text()).toContain(`Use ${host!.label} through SSH?`);
  await test.play("n");
  askAboutClear(test.app);
  await test.pass(60_000);
  expect(test.app.isFree()).toBe(true);
});

it("^K “connect” leads to connecting another machine while one is connected", async () => {
  const test = createTestApp({ size: [80, 24] });
  await test.play("<ctrl+k>connect");
  expect(test.screen.text()).toMatch(/▎ +Connect a machine/u);
  expect(test.screen.text()).not.toMatch(/ Connect  /u);
  await test.play("<enter>");
  expect(test.screen.text()).not.toContain("No machine is connected yet");
});

it("says which machine is there after pairing", async () => {
  const client = createFakeClient();
  const all = client.overview.get();
  const [first, second] = all.hosts;
  const overview = createSignal({ ...all, hosts: [{ ...first!, phase: "connected" as const }] });
  const test = createTestApp({ client: { ...client, overview }, size: [100, 24] });
  await test.play("<ctrl+k>pair with a machine<enter>", "https://pad.example/pair#token=x<enter>");
  await test.pass(500);
  overview.set({
    ...overview.get(),
    hosts: [...overview.get().hosts, { ...second!, phase: "connected" }],
  });
  await test.pass(3_500);
  expect(test.screen.row(23)).toContain(`${second!.label} is connected.`);
});

it.each([
  ["artifact", "Artifacts"],
  ["snoozed", "Snoozed threads"],
])("^K “%s” finds %s first", async (typed, name) => {
  const test = createTestApp({ size: [80, 24] });
  await test.play(`<ctrl+k>${typed}`);
  expect(test.screen.text()).toMatch(new RegExp(`▎ +${name}`, "u"));
});

it("a machine gets a name from its menu", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+k>environments<enter>", "<ctrl+k>rename machine");
  expect(test.screen.text()).toMatch(/▎ +Rename machine/u);
  await test.play("<enter>");
  expect(test.screen.text()).toContain("Name of the machine");
});

it("the page for no machine is not offered while one is connected, and never says something untrue", async () => {
  const client = createFakeClient();
  const all = client.overview.get();
  const overview = createSignal<typeof all>({ ...all, hosts: [], threads: [] });
  const test = createTestApp({ client: { ...client, overview }, size: [140, 40] });
  await test.play("<ctrl+k>connect");
  expect(test.screen.text()).toMatch(/ Connect +/u);
  await test.play("<escape>");
  test.app.push(createConnectPage(test.app, null));
  await test.pass(0);
  expect(test.screen.text()).toContain("No machine is connected yet.");
  test.app.toList();
  overview.set(all);
  await test.pass(0);
  expect(test.screen.text()).not.toContain("No machine is connected yet.");
  expect(test.app.table.possible(test.app.table.find("connect.open")!)).toBe(false);
});
