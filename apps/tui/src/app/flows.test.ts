/** What a person does in a row, from the keys to what stands on the screen. */
import { describe, expect, it, vi } from "vite-plus/test";
import { createFakeClient } from "../client/fake.ts";
import { createSignal } from "../client/signal.ts";
import { withoutNumbers } from "../client/sentence.ts";
import { pressAnswer } from "../ui/blocks/answers.ts";
import { mouse } from "../ui/testing.ts";
import { askWhenListed } from "./preferences/symbols.ts";
import { asRead } from "./palette/palette.ts";
import { arrange } from "./conversation/arrange.ts";
import { openWhenKnown } from "./open-thread.ts";
import { createTestApp } from "./testing.ts";
import { soon } from "./testing-soon.ts";

const hints = (test: ReturnType<typeof createTestApp>) =>
  test.screen.row(test.screen.terminal.rows - 1);

it("goes from one waiting thread to the next, answers, settles and undoes", async () => {
  const test = createTestApp();
  await test.play("<ctrl+g>");
  expect(test.screen.row(0)).toContain("Add keyboard control for penalties");
  await test.pass(400);
  await test.play("<enter>");
  // An answer waits a moment, because it could be the first letter of a word.
  await test.play("y");
  expect(test.screen.text()).toContain("Pending Approval");
  await test.pass(750);
  expect(test.screen.text()).not.toContain("Pending Approval");

  await test.play("<ctrl+g>");
  expect(test.screen.row(0)).toContain("Which date format");
  await test.pass(400);
  await test.play("2");
  await test.pass(750);
  expect(test.screen.text()).toContain("Which groups get their own colour?");
  await test.play("13<enter>");
  expect(test.screen.text()).not.toContain("Awaiting Input");

  // The failed one is on a machine that is away, so what it says may no longer be true.
  await test.play("<ctrl+g>");
  expect(test.screen.row(0)).toContain("Golden score");
  await test.play("<escape><escape>");
  await test.play("<ctrl+k>golden<enter><escape>s");
  expect(hints(test)).toContain("Settled, now at the end of the list. ^Z undoes");
  const golden = () =>
    test.app.overview().threads.find((row) => row.title.startsWith("Golden"))?.shelf;
  expect(golden()).toBe("settled");
  await test.play("<escape><ctrl+z>");
  expect(golden()).toBe("active");
  await test.pass(4_000);
  expect(hints(test)).not.toMatch(/undone|Took back/iu);
});

it("sends, queues while the agent works, and stops with two presses", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "And the search?<enter>");
  expect(test.screen.text()).toContain("❯ And the search?");
  expect(hints(test)).toContain("Enter queue   ^S steer");
  await test.play("Then the filter<enter>");
  expect(test.screen.text()).toMatch(/Then the filter +queued/u);
  await test.play("<ctrl+c>");
  expect(hints(test)).toContain("Stop this turn and pause 1 queued me");
  await test.play("<ctrl+c>");
  expect(test.screen.text()).toContain("Paused. 1 queued message waits");
  await test.play("<escape><escape>");
  expect(test.screen.text()).toContain("Paused, message queued");
  await test.play("<ctrl+k>member<enter><ctrl+r>");
  expect(test.screen.text()).not.toContain("Paused. 1 queued");
});

it("marks a thread whose turn a restart ended until somebody writes there", async () => {
  const test = createTestApp({ size: [120, 40] });
  const member = () =>
    test.app.overview().threads.find((row) => row.title.toLowerCase().includes("member"))!;
  const row = () =>
    test.screen
      .text()
      .split("\n")
      .find((line) => line.includes(member().title.slice(0, 20)));
  test.client.fake.cutOff(member().ref);
  await test.pass(0);
  expect(row()).toContain("◌");
  const place = test.screen.find("◌")!;
  expect(test.screen.cell(place.x, place.y).ink).toBe("woke");
  await test.play("<ctrl+k>member<enter>", "Go on<enter>");
  await test.pass(0);
  expect(row()).not.toContain("◌");
});

it("the second Ctrl+C does nothing when the turn ended before it", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "And the search?<enter>", "<ctrl+c>");
  for (let step = 0; step < 60; step += 1) test.client.fake.step();
  await test.play("<ctrl+c>");
  expect(test.hasQuit()).toBe(false);
  expect(hints(test)).not.toContain("Stopped");
});

it("declines with words, but not with words that were there before the request", async () => {
  const test = createTestApp();
  await test.play("<ctrl+g><tab>", "Not here");
  expect(test.screen.text()).toContain("Enter declines this and sends your message");
  await test.play("<enter>");
  expect(test.screen.text()).not.toContain("Pending Approval");
  expect(test.screen.text()).toContain("Not here");
});

it("comes back to the same row and keeps the draft", async () => {
  const test = createTestApp();
  await test.play(
    "<down><down><down><down><down><down><enter>",
    "half a thought",
    "<escape><escape>",
  );
  expect(test.screen.find("▎")?.y).toBe(10);
  expect(test.screen.cursor).toBeNull();
  await test.play("<up><down><enter>");
  expect(test.screen.text()).toContain("❯ half a thought");
});

it("starts a thread and opens it", async () => {
  const test = createTestApp({ folder: "/home/mathis/Projects/judo-club-site/src" });
  await test.play("<ctrl+n>");
  expect(test.screen.text()).toContain("judo-club-site");
  await test.play("<ctrl+o>", "scoreb<enter>", "<ctrl+o>", "new worktree from<enter>");
  expect(test.screen.text()).toMatch(/Workspace +New worktree/u);
  await test.play("Show the clock on the big display<enter>");
  expect(test.screen.row(0)).toContain("Show the clock on the big display");
  await test.play("<escape><escape>");
  expect(test.screen.text()).toContain("Threads");
});

it("a failed action says why and tries again with Ctrl+R", async () => {
  const test = createTestApp();
  test.client.fake.failNext("settle", "homelab-dev did not answer.");
  await test.play("s");
  expect(hints(test)).toContain("Größere Anzeige für 日…: homelab-dev did not answer.");
  await test.pass(10_000);
  expect(hints(test)).toContain("did not answer");
  await test.play("<ctrl+r>");
  expect(hints(test)).toContain("Settled");
});

it("sends one answer while the server takes its time, and says that it does", async () => {
  const test = createTestApp();
  await test.play("<ctrl+g>");
  await test.pass(400);
  test.client.fake.latency(60_000);
  await test.play("y");
  await test.pass(750);
  await test.pass(400);
  expect(test.screen.text()).toContain("Sending your answer");
  await test.play("n");
  expect(test.screen.text()).toContain("Pending Approval");
});

it("reads Esc and a quick letter over SSH as Esc, then the letter", async () => {
  const test = createTestApp();
  await test.play("<down><down><down><down><down><down><enter>", "<alt+s>");
  expect(test.app.overview().threads.filter((row) => row.shelf === "settled")).toHaveLength(2);
});

it("keeps the marked row where it is when threads arrive above it", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client, size: [80, 15] });
  await test.play("<end><up><up>");
  const before = test.screen.find("▎");
  const project = client.overview.get().projects[0]!;
  for (const text of ["One more", "And another"])
    await client.startThread({
      environmentId: project.environmentId,
      projectId: project.id,
      text,
      model: null,
      workspace: { kind: "project" },
    });
  await test.pass(0);
  expect(test.screen.find("▎")).toEqual(before);
});

it("widens and hides the list, and remembers both", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play("++");
  expect(test.settings().listWidth).toBe(46);
  await test.play("w");
  expect(test.settings().listHidden).toBe(true);
  expect(test.screen.row(5)).not.toContain("│");
  await test.play("w");
  expect(test.screen.row(5)).toContain("│");
});

it("works with the mouse alone", async () => {
  const test = createTestApp();
  const click = async (text: string) => {
    const at = test.screen.find(text)!;
    test.screen.click(at.x, at.y);
    await test.pass(0);
  };
  await click("Golden score");
  expect(test.screen.row(0)).toContain("Golden score");
  await click("^K all commands");
  expect(test.screen.text()).toContain("Threads and commands");
  await click("Esc back");
  await click("Esc read");
  await click("Esc threads");
  expect(test.screen.row(0)).toContain("Threads");
  await click("▸ Snoozed 1");
  expect(test.screen.text()).toContain("Trainer-Login");
});

it("opens the thread named at the start by its link or its ID", async () => {
  for (const name of ["zfs", "https://app.t3.codes/threads/env-laptop/zfs?from=mail"]) {
    const test = createTestApp({ client: createFakeClient({ cached: true }) });
    openWhenKnown(test.app, name);
    await test.pass(0);
    expect(test.screen.row(0)).toContain("Plan the switch to ZFS mirrors");
  }
  const test = createTestApp();
  openWhenKnown(test.app, "gone");
  await test.pass(0);
  expect(hints(test)).toContain("No connected machine has this thread.");
});

it("survives a window of any size", async () => {
  const test = createTestApp();
  await test.play("<down><down><down><down><down><down><enter>", "a draft that stays", "<ctrl+k>");
  for (const [columns, rows] of [
    [1, 1],
    [40, 10],
    [41, 11],
    [109, 12],
    [110, 10],
    [160, 11],
    [400, 100],
    [80, 24],
  ] as const) {
    test.screen.resize(columns, rows);
    await test.pass(0);
  }
  await test.play("<escape>");
  expect(test.screen.text()).toContain("a draft that stays");
});

it("the wheel takes the mark along, so no key acts on a row nobody sees", async () => {
  const test = createTestApp({ size: [80, 14] });
  await test.send(mouse("wheel-down", 20, 5));
  const mark = test.screen.find("▎");
  // Under the heading of its part.
  expect(mark?.y).toBe(2);
  expect(test.screen.row(1)).not.toContain("Größere Anzeige");
});

it("goes back and forward by key from an empty box, and from word to word in a text", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>golden<enter>", "<ctrl+k>member<enter>", "<ctrl+k>golden<enter>");
  const title = () => test.app.page().title().text;
  await test.play("<alt+left>");
  expect(title()).toContain("member");
  await test.play("<alt+left>");
  expect(title()).toContain("Golden");
  await test.play("<alt+right>");
  expect(title()).toContain("member");
  await test.play("two words", "<alt+left>", "!");
  expect(test.screen.text()).toContain("❯ two !words");
});

it("undo in a text box never touches a thread, and brings its row back outside of one", async () => {
  const test = createTestApp();
  const settled = () => test.app.overview().threads.filter((row) => row.shelf === "settled").length;
  await test.play("<down><down><down><down><down><down>s");
  expect(settled()).toBe(2);
  await test.play("<ctrl+n><ctrl+z>");
  expect(settled()).toBe(2);
  expect(hints(test)).toContain("no change in the text");
  await test.play("<escape><up><up><ctrl+z>");
  expect(settled()).toBe(1);
  await test.pass(0);
  expect(test.screen.row(test.screen.find("▎")!.y)).toContain("Golden score");
});

it("hiding the list puts the keys into the page beside it", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play("<down><down><down><down><down><down><enter><escape><escape>w");
  expect(test.app.page().places()).toContain("conversation");
});

it("asks for the symbols once, in a calm moment of the list", async () => {
  const client = createFakeClient();
  const all = client.overview.get();
  const hosts = all.hosts.map((host) => ({ ...host, phase: "connected" as const, problem: null }));
  const threads = all.threads.filter(({ status }) => status !== "approval" && status !== "input");
  const overview = createSignal({ ...all, hosts: all.hosts, threads });
  const test = createTestApp({ client: { ...client, overview } });
  const asks = () => test.screen.text().includes("Which row looks right?");
  askWhenListed(test.app);
  await test.pass(20_000);
  // Before a thread was opened the list is there to find the work.
  expect(asks()).toBe(false);
  await test.play("<enter><escape><escape>");
  await test.pass(20_000);
  // One machine is away.
  expect(asks()).toBe(false);
  overview.set({ ...overview.get(), hosts });
  await test.pass(3_000);
  await test.play("<down>");
  await test.pass(3_000);
  expect(asks()).toBe(false);
  await test.pass(6_000);
  expect(asks()).toBe(true);
  await test.play("<escape>");
  await test.pass(20_000);
  expect(asks()).toBe(false);
  expect(test.settings().symbols).toBe("plain");
});

it("begins at the top, and says who waits when that is out of sight", async () => {
  const test = createTestApp({ fromTop: false, size: [80, 12] });
  await test.pass(0);
  expect(test.screen.row(test.screen.find("▎")!.y)).toContain("Größere Anzeige");
  expect(test.screen.row(1)).toContain("▾ Pinned");
  await test.play("<end>");
  expect(test.screen.text()).toMatch(/─ ↑ \d more, \d needs? you/u);
});

it("an opened part of the list comes into sight", async () => {
  const test = createTestApp({ size: [80, 13] });
  await test.play("<end><down><down><enter>");
  expect(test.screen.text()).toContain("Drop the old deploy script");
});

it("the words at the edges can be clicked", async () => {
  const test = createTestApp();
  const click = async (text: string) => {
    const at = test.screen.find(text)!;
    test.screen.click(at.x + 1, at.y);
    await test.pass(0);
  };
  await click("2 need you");
  expect(test.screen.row(0)).toContain("Add keyboard control");
  await click("Waiting for you");
  expect(test.screen.cursor).not.toBeNull();
  await click("Opus 5.5, Supervised");
  expect(test.screen.text()).toContain("Options for this thread");
  await test.play("<escape><escape><escape>", "<ctrl+k>golden<enter><escape>g");
  await click("End for latest");
  expect(test.screen.text()).toContain("All 48 tests pass");
  expect(test.screen.text()).not.toContain("End for latest");
});

it("puts what begins with the typed letters first, and what cannot be chosen last", async () => {
  const test = createTestApp();
  await test.play("<ctrl+n><ctrl+o>work");
  const y = test.screen.find("New worktree")!.y;
  expect(y).toBeLessThan(test.screen.find("Current checkout")!.y);
  await test.play("<escape><ctrl+o>model");
  const rows = test.screen.text().split("\n");
  const at = (text: string) => rows.findIndex((row) => row.includes(text));
  expect(at("Cursor Auto")).toBeGreaterThan(at("GPT-5.4"));
});

it("a result does not follow to another place", async () => {
  const test = createTestApp();
  await test.play("u");
  expect(hints(test)).toContain("Marked");
  await test.play("<ctrl+n>");
  expect(hints(test)).not.toContain("Marked");
});

it("a short break changes no row, a longer one makes them all quiet", async () => {
  const test = createTestApp();
  const [home] = test.client.overview.get().hosts;
  test.client.fake.disconnect(home!.environmentId);
  await test.pass(4_000);
  expect(test.screen.text()).toContain("Pending Approval");
  await test.pass(1_500);
  expect(test.screen.text()).not.toContain("Pending Approval");
  test.client.fake.reconnect(home!.environmentId);
  await test.pass(0);
  expect(test.screen.text()).toContain("Pending Approval");
});

it("a thread opened from the list has the cursor in its box, also when it was left while reading", async () => {
  const test = createTestApp();
  await test.play("<down><down><down><down><down><down><enter><escape><escape>");
  expect(test.screen.cursor).toBeNull();
  await test.play("<enter>");
  expect(test.screen.cursor).not.toBeNull();
});

it("answers that last only mark their row, and a sentence typed by mistake answers nothing", () => {
  const answers = [{ key: "y" }, { key: "a", confirm: true }, { key: "n" }];
  const start = { mark: null, lockedUntil: 0 };
  expect(pressAnswer(start, answers, "a", 0)).toMatchObject({ chosen: null, state: { mark: 1 } });
  expect(pressAnswer(start, answers, "y", 0).chosen).toBe(0);
  let { state, locked } = pressAnswer(start, answers, "w", 0);
  expect(locked).toBe(true);
  ({ state } = pressAnswer(state, answers, "a", 500));
  // Each letter begins the second again.
  expect(pressAnswer(state, answers, "n", 1_400).chosen).toBeNull();
  expect(pressAnswer(state, answers, "n", 1_600).chosen).toBe(2);
});

it("searches for what is typed after /, also where nothing can be found, and runs none of it", async () => {
  const test = createTestApp();
  await test.play("/settle");
  expect(test.screen.text()).toContain("❯ settle");
  expect(test.app.overview().threads.filter(({ shelf }) => shelf === "settled")).toHaveLength(1);
  await test.play("<escape>", "<ctrl+k>member<enter>", "<escape>/filter");
  expect(test.screen.text()).toContain("❯ filter");
  await test.play("<escape><escape><ctrl+g>");
  await test.pass(400);
  await test.play("/yes");
  expect(test.app.overview().threads[1]?.status).toBe("approval");
});

it("stays with those that wait before it goes to news, and only quits from the list", async () => {
  const test = createTestApp();
  const at = () => test.app.rowOf(test.app.page().thread!()!)!.status;
  await test.play("<ctrl+g>");
  expect(at()).toBe("approval");
  await test.play("<ctrl+g>");
  expect(at()).toBe("input");
  await test.play("<ctrl+g>");
  expect(at()).toBe("approval");
  await test.pass(400);
  await test.play("y<ctrl+g><ctrl+g>");
  expect(hints(test)).toContain("No other thread needs you.");
  await test.play("<ctrl+k>member<enter><ctrl+c><ctrl+c>");
  expect(hints(test)).toContain("Nothing runs. ^Q quits.");
  expect(test.hasQuit()).toBe(false);
});

it("settles ticked threads together, names the one that cannot, and brings them back in one step", async () => {
  const test = createTestApp();
  const settled = () =>
    test.app.overview().threads.filter(({ shelf }) => shelf === "settled").length;
  const before = settled();
  await test.play("vv<down><down><down>v");
  expect(test.screen.text()).toContain("3 threads ticked");
  await test.play("s");
  expect(test.screen.text()).toContain("2 of 3 threads settled. Add keyboard control");
  expect(settled()).toBe(before + 2);
  await test.play("<escape><ctrl+z>");
  expect(settled()).toBe(before);
});

it("says every key in full at 80 columns", async () => {
  const test = createTestApp();
  const keys = () => test.screen.text().split(" Keys ")[1];
  await test.play("?");
  expect(keys()).not.toContain("…");
  await test.play("<escape><ctrl+k>member<enter><escape>?");
  expect(keys()).not.toContain("…");
});

it("searches again for what led to a thread before", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "<ctrl+k>recent searches<enter>");
  expect(test.screen.text()).toContain("▎  member");
  await test.play("<enter>");
  expect(test.screen.text()).toContain("❯ member");
});

it("a result stays with the page it came from, and goes when the next thing is done", async () => {
  const test = createTestApp();
  await test.play("<ctrl+g>");
  await test.pass(400);
  const slow = Promise.withResolvers<{ ok: true }>();
  const answer = test.app.act(() => slow.promise, { say: "Allowed once." });
  await test.play("<ctrl+g>");
  slow.resolve({ ok: true });
  await answer;
  await test.pass(0);
  expect(test.screen.text()).not.toContain("Allowed once.");
});

it("finds plan mode by its own words, in Ctrl+O before any model and in Ctrl+K", async () => {
  const test = createTestApp();
  for (const [words, mode] of [
    ["plan", "Plan"],
    ["mode plan", "Plan"],
    ["plan off", "Build"],
    ["build", "Build"],
  ] as const) {
    await test.play("<ctrl+k>member<enter>", `<ctrl+o>${words}`);
    expect(test.screen.text()).toMatch(new RegExp(`▎ +Mode +✓? *${mode}`, "u"));
    await test.play("<escape>");
  }
  await test.play("<ctrl+k>plan mode<enter>");
  expect(test.screen.text()).toContain("Plan mode is on.");
});

it("shows a comment that was found as words, not as its tag", () => {
  expect(
    asRead(
      '…sectionTitle="Uncommitted" filePath="src/a.ts" startIndex="3"> clamp is wrong </review_comment>',
    ),
  ).toBe("… src/a.ts clamp is wrong");
  expect(asRead('const side = x("a"); y="b"')).toBe('const side = x("a"); y="b"');
});

it("keeps the marked row in sight when the list loses room", async () => {
  const test = createTestApp({ size: [80, 24] });
  await test.play("<end>");
  const marked = () => test.screen.text().includes("▎");
  test.screen.resize(80, 14);
  await test.pass(0);
  expect(marked()).toBe(true);
});

it("undoes what the line offers, also with the cursor in a box, until something is typed", async () => {
  const test = createTestApp();
  const pinned = () =>
    test.app.overview().threads.find((row) => row.title.startsWith("Golden"))?.pinned;
  await test.play("<ctrl+k>golden<enter>", "<ctrl+k>pin thread<enter>");
  expect(test.screen.text()).toContain("^Z undoes");
  expect(test.app.page().line?.()?.focused).toBe(true);
  await test.play("<ctrl+z>");
  expect(pinned()).toBe(false);
  await test.play("<ctrl+k>pin thread<enter>", "x");
  expect(test.screen.text()).not.toContain("^Z undoes");
  await test.play("<ctrl+z>");
  expect(pinned()).toBe(true);
});

it("shows nothing as new that was only new when the last run ended, and nothing settled as unread", async () => {
  const client = createFakeClient({ cached: true });
  const test = createTestApp({ client });
  expect(test.screen.text()).not.toContain("Done");
  client.fake.goLive();
  await test.pass(0);
  expect(test.screen.text()).toContain("Done");
  await test.play("<ctrl+k>golden<enter><escape>s", "<escape><escape>");
  const golden = test.app.overview().threads.find((row) => row.title.startsWith("Golden"))!;
  await client.markUnread(golden.ref);
  await test.play("<ctrl+k>golden");
  expect(test.screen.text()).not.toMatch(/✓ Golden/u);
});

it("says under the list what the thread on the screen does, also before its row is there", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client, size: [120, 40] });
  await test.play("<down><down><down><down><down><down><ctrl+n>Something new<enter>");
  await test.pass(0);
  expect(test.screen.row(38).slice(0, 40)).toContain("Working");
});

it.each(["delete", "remove", "archive"])(
  "^K %s begins with what is done, not with a setting",
  async (word) => {
    const test = createTestApp();
    await test.play(`<ctrl+k>${word}`);
    const rows = test.screen.text().split("\n");
    const first = rows.findLastIndex((row) => row.startsWith("▎"));
    expect(rows[first]!.toLowerCase()).toContain(word);
    expect(rows[first]).not.toMatch(/: (?:on|off|\d)/u);
  },
);

it("takes a step back only where it was done, and says which one", async () => {
  const test = createTestApp();
  const titles = () => test.app.overview().projects.map(({ title }) => title);
  await test.play("<ctrl+k>projects<enter><home>r", "<ctrl+u>Anders<enter>");
  await test.play("<escape><ctrl+z>");
  expect(titles()).toContain("Anders");
  expect(hints(test)).toContain("There is nothing to undo.");
  await test.play("<ctrl+k>projects<enter><ctrl+z>");
  expect(titles()).not.toContain("Anders");
  expect(hints(test)).toContain("Took back “Renamed” in Projects.");
  await test.play("<escape><home><down><down><down><down><down><down>s", "<ctrl+z>");
  expect(hints(test)).toContain("Settle of “Golden score");
});

it("comes back to the same line of the changes", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>golden<enter><ctrl+d><down><down>");
  const line = () =>
    test.screen
      .text()
      .split("\n")
      .find((row) => row.startsWith("▎"));
  const before = line();
  expect(before).toContain("schedule");
  await test.play("<ctrl+d><ctrl+d>");
  await test.pass(0);
  expect(line()).toBe(before);
});

it("names things by what they are and never by their number", () => {
  const id = "6493a10f-1b2c-4d3e-8f90-0123456789ab";
  expect(withoutNumbers(`Thread ${id} has a queued message.`)).toBe(
    "This thread has a queued message.",
  );
  expect(withoutNumbers(`Run run:thread:${id}:ordinal:3 does not belong to thread "${id}".`)).toBe(
    "This turn does not belong to the thread.",
  );
});

it("says once what a key does, also when two actions share it", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play("<ctrl+k>member<enter><escape>?");
  expect(test.screen.text().split(" Keys ")[1]!.match(/\^S /gu)).toHaveLength(1);
});

it("^K never begins with something that cannot be done now", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>permissions");
  const first = test.screen
    .text()
    .split("\n")
    .find((row) => row.startsWith("▎"));
  expect(first).toMatch(/^▎ +\S/u);
  expect(first).not.toContain("Open a thread first");
});

it("finds the effort of a model by any of its names, and says only what is not as usual", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>");
  expect(test.screen.text()).toContain("━ Opus 5.5, Supervised");
  await test.play("<ctrl+o>effort");
  expect(test.screen.text()).toMatch(/▎ +Reasoning +✓? *Low/u);
  await test.play("<ctrl+u>effort low<enter>");
  await test.pass(0);
  expect(test.screen.text()).toContain("━ Opus 5.5, Low, Supervised");
});

it("says that settled threads are on their way, and does not close them again meanwhile", async () => {
  const client = createFakeClient();
  const overview = createSignal({
    ...client.overview.get(),
    threads: client.overview.get().threads.filter(({ shelf }) => shelf !== "settled"),
  });
  const slow = Promise.withResolvers<{ ok: true }>();
  const loadOlder = vi.fn(() => slow.promise);
  const test = createTestApp({ client: { ...client, overview, loadOlder } });
  await test.play("<end><down><down><enter>");
  expect(test.screen.text()).toMatch(/▾ Settled \d+, loading/u);
  await test.play("<enter>");
  expect(test.screen.text()).toMatch(/▾ Settled \d+, loading/u);
  expect(loadOlder).toHaveBeenCalledTimes(1);
  slow.resolve({ ok: true });
  await test.pass(0);
  expect(test.screen.text()).not.toContain("loading");
});

it("tells the machines when nobody looks at the terminal, and once when somebody is back", async () => {
  const client = createFakeClient();
  const attend = vi.spyOn(client, "attend");
  const test = createTestApp({ client });
  await test.play("<down>");
  expect(attend).not.toHaveBeenCalled();
  await test.send({ type: "focus", focused: false });
  expect(attend).toHaveBeenLastCalledWith(false);
  await test.send({ type: "focus", focused: true });
  await test.play("<down>");
  expect(attend.mock.calls).toEqual([[false], [true]]);
  await test.send({ type: "focus", focused: false });
  await test.play("<down>");
  expect(attend).toHaveBeenLastCalledWith(true);
});

it("goes back and forward through threads and pages, and Esc keeps its meaning", async () => {
  const test = createTestApp();
  const place = () => test.app.page().key;
  await test.play("<ctrl+k>go back");
  expect(test.screen.text()).toContain("There is nothing before this.");
  await test.play("<escape><enter>");
  const first = place();
  await test.play("<ctrl+k>member<enter>");
  const second = place();
  await test.play("<ctrl+d>");
  const diff = place();
  await test.play("<ctrl+k>environments<enter>");
  expect(new Set([first, second, diff, place()]).size).toBe(4);
  await test.play("<ctrl+k>go back<enter>");
  expect(place()).toBe(diff);
  await test.play("<ctrl+k>go back<enter>");
  expect(place()).toBe(second);
  await test.play("<ctrl+k>go back<enter>");
  expect(place()).toBe(first);
  await test.play("<ctrl+k>go forward<enter>");
  expect(place()).toBe(second);
  // Something new ends what was forward.
  await test.play("<ctrl+k>projects<enter>");
  await test.play("<ctrl+k>go forward");
  expect(test.screen.text()).toContain("There is nothing after this.");
  await test.play("<escape><escape>");
  expect(place()).toBe(second);
  await test.play("<escape><escape>");
  expect(place()).toBe("threads");
  await test.play("<ctrl+k>go back<enter>");
  expect(place()).toBe("projects");
});

it("opens the named thread once, also when opening it changes what is known", async () => {
  const client = createFakeClient();
  const row = client.overview.get().threads.at(-1)!;
  const { open } = client;
  let opened = 0;
  client.open = (ref) => {
    opened += 1;
    if (opened > 20) throw new Error("It goes round in circles.");
    client.fake.reconnect(row.ref.environmentId);
    return open(ref);
  };
  const test = createTestApp({ client });
  openWhenKnown(test.app, row.ref.threadId);
  await test.pass(0);
  expect(test.app.page().thread?.()).toEqual(row.ref);
  expect(opened).toBeLessThan(5);
});

it("Enter can make a new line, and ^S sends then, in a thread and in a new one", async () => {
  const test = createTestApp({ settings: { enterInBox: "line" }, size: [100, 30] });
  await test.play("<ctrl+k>member<enter>", "One<enter>two");
  expect(test.screen.text()).toMatch(/❯ One\n +two/u);
  expect(hints(test)).toContain("^S send");
  expect(hints(test)).not.toContain("Enter");
  await test.play("<ctrl+s>");
  expect(test.screen.text()).toMatch(/❯ One/u);
  await test.play("Then<enter>two");
  expect(hints(test)).toContain("^S queue");
  await test.play("<ctrl+k>steer the message");
  expect(test.screen.text()).toContain("Steer the message in the box");
  await test.play("<escape><ctrl+s>");
  expect(test.screen.text()).toMatch(/❯ Then +queued/u);
  await test.play("<ctrl+n>First<enter>second");
  expect(test.app.page().key).toBe("new-thread");
  await test.play("<ctrl+s>");
  expect(test.app.page().thread?.()).not.toBe(null);
  // Sheets keep Enter.
  await test.play("<ctrl+k>projects<enter>");
  expect(test.app.page().key).toBe("projects");
});

it("opens a thread at my last message when nothing in it is new", async () => {
  const first = createTestApp({ size: [80, 15] });
  await first.play("<ctrl+k>golden score timer<enter>");
  expect(first.screen.text()).not.toContain("❯ The golden score timer loses");
  const test = createTestApp({ size: [80, 15], settings: { openAt: "mine" } });
  await test.play("<ctrl+k>golden score timer<enter>");
  // The first time something in it is new, and that comes first.
  await test.play("<escape>G<escape><ctrl+k>member<enter><escape><escape>");
  await test.pass(120_000);
  await test.play("<ctrl+k>golden score timer<enter>");
  expect(test.screen.text()).toContain("❯ The golden score timer loses");
});

it("says why nothing happens, and gives back what was typed when it did not work", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client, size: [100, 30] });
  await test.play("<ctrl+k>environments<enter>", "<ctrl+k>environments");
  expect(test.screen.text()).toContain("This page is open already.");
  await test.play("<escape><escape><home><shift+up>");
  expect(hints(test)).toContain("It is the first here");
  client.pair = async () => ({ ok: false, message: "This link was used before." });
  await test.play("<ctrl+k>pair with<enter>", "https://nas.example/pair#x<enter>");
  expect(test.screen.text()).toContain("https://nas.example/pair#x");
  expect(test.screen.text()).toContain("This link was used before.");
});

it("/model begins at the models, also for a new thread", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+n>/model<enter>");
  const row = test.screen.text().split("\n")[test.screen.find("▎")!.y]!;
  expect(row).toMatch(/^▎ +Model /u);
});

it("leaves out tool calls that a setting hides, says how many, and `a` opens all of a turn", () => {
  const at = Date.parse("2026-12-30T09:00:00Z");
  const base = { runId: "run" as never, revision: 1, at };
  const call = (key: string, state: "done" | "failed" | "running") =>
    ({
      ...base,
      key,
      kind: "tool",
      action: "command",
      label: `Ran ${key}`,
      state,
      grouped: true,
      startedAt: at,
      endedAt: state === "running" ? null : at,
      more: false,
    }) as const;
  const group = (key: string, state: "done" | "failed" | "running") =>
    ({
      ...base,
      key,
      kind: "work",
      label: key,
      open: true,
      state,
      thought: null,
      declined: 0,
      stopped: 0,
      startedAt: at,
      endedAt: state === "running" ? null : at,
    }) as const;
  const entries = [
    group("fine", "done"),
    call("a", "done"),
    group("broken", "failed"),
    call("b", "done"),
    call("c", "failed"),
    group("now", "running"),
    call("d", "done"),
    call("e", "running"),
  ] as unknown as Parameters<typeof arrange>[0];
  const shown = (calls: "all" | "failed" | "none") =>
    arrange(entries, {
      running: true,
      news: null,
      loadingEarlier: false,
      agentsOpen: () => false,
      asked: [],
      failed: false,
      stopped: null,
      calls: () => calls,
    }).map((item) => ("hidden" in item && item.hidden ? `${item.key} -${item.hidden}` : item.key));
  expect(shown("all")).toEqual(["fine", "a", "broken", "b", "c", "now", "d", "e"]);
  expect(shown("failed")).toEqual(["broken -1", "c", "now -1", "e"]);
  expect(shown("none")).toEqual(["now -1", "e"]);
});

it("the thread list has the columns and parts that were chosen, and hides tags but never what needs somebody", async () => {
  const client = createFakeClient();
  const calls = client.overview.get().threads.find(({ status }) => status === "approval")!;
  const quiet = client.overview.get().threads.find(({ title }) => title.startsWith("Move member"))!;
  for (const { ref } of [calls, quiet]) await client.setTags(ref, ["later"]);
  const test = createTestApp({
    client,
    size: [110, 30],
    settings: { listColumns: ["branch", "age"], listParts: "project", hiddenTags: ["later"] },
  });
  await test.pass(0);
  const text = test.screen.text();
  expect(text).toMatch(/^ ▾ scoreboard 2 +│/mu);
  expect(text).toMatch(/^ ▾ judo-club-site 1 +│/mu);
  expect(text).not.toContain("Pending Approval");
  expect(text).toContain("Hidden by tags 1");
  expect(text).toContain(calls.title.slice(0, 25));
  expect(text).not.toContain(quiet.title.slice(0, 25));
  // Ticking a column again goes back with ^Z like every setting.
  await test.play("<ctrl+k>settings<enter>", "fcolumns<enter>", "state<enter><escape>");
  expect(test.settings().listColumns).toEqual(["state", "branch", "age"]);
  await test.play("<ctrl+z>");
  expect(test.settings().listColumns).toEqual(["branch", "age"]);
});

it("the list can be in the order of age, and says then why nothing can be moved in it", async () => {
  const test = createTestApp({ size: [110, 30], settings: { listOrder: "created" } });
  const { threads } = test.app.overview();
  const newest = threads
    .filter(({ shelf, pinned }) => shelf === "active" && !pinned)
    .toSorted((a, b) => b.createdAt - a.createdAt)[0]!;
  const pinned = threads.filter((row) => row.pinned).length;
  await test.play("<home>", ...Array.from({ length: pinned + 1 }, () => "<down>"));
  expect(test.app.target()?.key).toBe(newest.key);
  await test.play("<shift+down>");
  expect(hints(test)).toContain("The list is in the order of age.");
});

it("leads from ^K to the prices, from ? to other keys", async () => {
  const test = createTestApp({ size: [80, 24] });
  await test.play("<ctrl+k>prices<enter>");
  expect(test.app.page().key).toBe("usage");
  expect(test.screen.text().split("\n")[test.screen.find("▎")!.y]).toContain("What T3 knows");
  await test.play("<escape>", "?c");
  expect(test.app.page().key).toBe("keys");
});

describe("what is typed for a machine stays when it is refused", () => {
  const line = (test: ReturnType<typeof createTestApp>) =>
    test.screen.text().split("\n").at(-3) ?? "";
  const RENAME = "<ctrl+k>rename thread<enter>";

  it("with the reason, until the line is taken or left", async () => {
    const test = createTestApp();
    const { fake } = test.client;
    fake.failNext("rename", "This title is taken.");
    await test.play(RENAME, "<ctrl+u>Clock<enter>");
    expect(test.screen.text()).toContain("This title is taken.");
    // The next keys still belong to the line, not to the list behind it.
    await test.play("s 2");
    expect(test.screen.text()).toContain("Clocks 2");
    expect(test.screen.text()).not.toContain("This title is taken.");
    await test.play("<enter>");
    expect(test.screen.text()).toContain("Renamed.");
    expect(test.client.overview.get().threads.some(({ title }) => title === "Clocks 2")).toBe(true);
  });

  it("while the answer takes its time nothing is typed into it, and who left hears of it", async () => {
    const test = createTestApp();
    const { fake } = test.client;
    fake.latency(60);
    fake.failNext("rename", "This title is taken.", 2);
    await test.play(RENAME, "<ctrl+u>Clock<enter>", "sss<enter>");
    const said = () =>
      soon(async () => {
        await test.pass(1);
        expect(hints(test) + test.screen.text()).toContain("This title is taken.");
      });
    await said();
    expect(test.screen.text()).toMatch(/ Clock\s*\n/u);
    await test.play("<enter><escape>");
    await said();
    expect(line(test)).not.toContain("Clock");
    expect(hints(test)).toContain("This title is taken.");
  });

  it("a refused setting and a refused secret, which stays hidden", async () => {
    const test = createTestApp({ size: [120, 40] });
    const { fake } = test.client;
    fake.failNext("settings.set", "“someday” is no time.");
    await test.play("<ctrl+k>snooze times<enter>");
    await test.pass(500);
    await test.play("<enter><ctrl+u>90m, someday<enter>");
    expect(test.screen.text()).toContain("“someday” is no time.");
    expect(test.screen.text()).toContain("90m, someday");
    await test.play("<ctrl+u>90m<enter>");
    expect(test.screen.text()).toMatch(/Snooze times +90m/u);
    fake.failNext("agentSettings.setSecret", "The key was refused.");
    await test.play("<escape><ctrl+k>providers<enter>", "<enter>", "f", "api key", "<enter>");
    await test.play("<enter>", "sk-wrong<enter>");
    expect(test.screen.text()).toContain("The key was refused.");
    expect(test.screen.text()).toContain("********");
    expect(test.screen.text()).not.toContain("sk-wrong");
  });
});

it("shortens the project in a title and never takes a word of its name for the machine", async () => {
  const client = createFakeClient();
  const all = client.overview.get();
  const threads = all.threads.map((row) => ({ ...row, projectTitle: "notes on physics" }));
  const overview = createSignal({ ...all, threads });
  const test = createTestApp({ client: { ...client, overview }, size: [80, 24] });
  await test.play("<ctrl+k>golden<enter>");
  expect(test.screen.row(0)).toContain("note… on homelab-dev");
});
