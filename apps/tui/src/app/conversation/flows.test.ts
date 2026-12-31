/** What a person does in a conversation, from the keys to what stands on the screen and what was sent. */
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import type { TerminalEvent } from "../../term/types.ts";
import { mouse } from "../../ui/testing.ts";
import { createTestApp, type TestApp } from "../testing.ts";
import { at, behind, createScene, entry, type Scene } from "./scene.ts";
import * as asks from "./scenes-asks.ts";
import * as scenes from "./scenes.ts";

async function open(scene: Scene, size: readonly [number, number] = [80, 24]): Promise<TestApp> {
  const test = createTestApp({ client: scene.client, size });
  await test.play(scene.keys);
  await test.pass(400);
  return test;
}
const hints = (test: TestApp) => test.screen.row(test.screen.terminal.rows - 1);
const home = (test: TestApp) => test.app.overview().hosts[0]!.environmentId;
const pasted = (text: string): TerminalEvent => ({ type: "paste", text });

describe("requests", () => {
  it("approves with y, but not with a key that came too soon or without details", async () => {
    const scene = asks.approval();
    const test = createTestApp({ client: scene.client });
    await test.play(scene.keys, "y", "<enter>");
    expect(scene.calls.filter((call) => call.startsWith("decide"))).toEqual([]);
    await test.pass(400);
    expect(scene.calls.filter((call) => call.startsWith("decide"))).toEqual([]);
    await test.play("y");
    await test.pass(750);
    expect(scene.calls).toContain("decide accept");

    const bare = asks.approval(
      asks.approvalRequest({
        loading: true,
        detail: null,
        decisions: asks.approvalRequest().decisions.slice(-1),
      }),
    );
    const waiting = await open(bare);
    await waiting.play("y");
    expect(waiting.screen.text()).toContain("That cannot be answered yet.");
    await waiting.pass(1_100);
    expect(bare.calls.filter((call) => call.startsWith("decide"))).toEqual([]);
    await waiting.play("n");
    await waiting.pass(750);
    expect(bare.calls).toContain("decide decline");
  });

  it("shows every line of a long command", async () => {
    const lines = Array.from({ length: 60 }, (_, index) => `line-${index + 1};`);
    const scene = asks.approval(asks.approvalRequest({ detail: lines.join("\n") }));
    const test = await open(scene, [60, 15]);
    const seen = new Set<string>();
    for (let page = 0; page < 20; page += 1) {
      for (const line of test.screen.text().match(/line-\d+;/gu) ?? []) seen.add(line);
      await test.play("<space>");
    }
    expect(seen.size).toBe(60);
  });

  it("never takes the keys from the box, and text begun before keeps its Enter", async () => {
    const scene = scenes.thread();
    const test = await open(scene);
    await test.play("Half a thought");
    scene.change({ requests: [asks.approvalRequest()] });
    await test.pass(400);
    await test.play(" y");
    expect(test.screen.text()).toContain("❯ Half a thought y");
    expect(hints(test)).toContain("Enter queue");
    await test.play("<tab>", "<tab>");
    expect(test.screen.text()).toContain("Enter declines this and sends your message");
    expect(hints(test)).toContain("Enter decline and send   ^S queue");
    await test.play("<enter>");
    expect(scene.calls).toContain("redirect Half a thought y");
  });

  it("answers three questions: a number, several, and own words", async () => {
    const scene = asks.question();
    const test = await open(scene);
    await test.play("2");
    await test.pass(750);
    expect(test.screen.text()).toContain("2 of 3");
    await test.play("13<enter>");
    expect(test.screen.text()).toContain("Is there anything else to know?");
    await test.play("<tab>", "Nur im Winter", "<enter>");
    expect(scene.calls).toContain(
      `answer ${JSON.stringify({
        format: { selected: ["2026-01-12"], text: "" },
        groups: { selected: ["Kinder", "Erwachsene"], text: "" },
        note: { selected: [], text: "Nur im Winter" },
      })}`,
    );
  });

  it("declines nothing while offline and keeps the text", async () => {
    const scene = asks.approval();
    const test = await open(scene);
    await test.play("<tab>", "Not here");
    scene.client.fake.disconnect(home(test));
    await test.play("<enter>");
    expect(test.screen.text()).toContain("Nothing was declined");
    expect(test.screen.text()).toContain("❯ Not here");
    await test.play("<tab>");
    await test.pass(400);
    await test.play("y");
    expect(scene.calls.filter((call) => /^(?:decide|redirect)/u.test(call))).toEqual([]);
  });
});

it("goes from one approval to the next, and declines all of them with words", async () => {
  const second = asks.approvalRequest({
    id: RuntimeRequestId.make("approval-2"),
    detail: "rm -rf build",
  });
  const scene = asks.approval(asks.approvalRequest(), second);
  const test = await open(scene);
  expect(test.screen.text()).toContain("1 more after this");
  await test.play("<tab>", "Not this");
  expect(test.screen.text()).toContain("Enter declines all 2 and sends your message");
  await test.play("<ctrl+u><tab>");
  await test.pass(400);
  await test.play("y");
  await test.pass(750);
  scene.change({ requests: [second] });
  // The next one appears under the same finger.
  await test.play("y");
  expect(test.screen.text()).toContain("rm -rf build");
  expect(scene.calls.filter((call) => call.startsWith("decide"))).toEqual(["decide accept"]);
  await test.pass(900);
  await test.play("n");
  await test.pass(750);
  expect(scene.calls).toContain("decide decline");
});

it("lets no word answer an approval, and asks again before what lasts longer", async () => {
  const scene = asks.approval();
  const test = await open(scene);
  const decided = () => scene.calls.filter((call) => call.startsWith("decide"));
  await test.play("what a nice day");
  expect(decided()).toEqual([]);
  expect(test.screen.text()).toContain("❯ what a nice day");
  await test.pass(1_100);
  await test.play("<ctrl+u><tab>", "a");
  expect(decided()).toEqual([]);
  await test.play("<enter>");
  expect(decided()).toEqual(["decide acceptForSession"]);
});

it("waits since the question came, says so for a stopped turn and an empty /", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>penalties<enter>");
  await test.pass(400);
  await test.play("<tab>", "later", "<ctrl+s>");
  expect(test.screen.text()).toContain("Waiting for you, 11m");
  const stopped = createTestApp();
  await stopped.play("<ctrl+k>member<enter>", "Go<enter>");
  await stopped.pass(2_000);
  await stopped.play("<ctrl+c><ctrl+c>");
  expect(stopped.screen.text()).toMatch(/You stopped after \d+s/u);
  expect(stopped.screen.text()).not.toContain("New since you left");
});

it("answers after leaving for the list, and draws dim keys wherever they do nothing", async () => {
  const scene = asks.approval();
  const test = await open(scene);
  const isDim = () => {
    const at = test.screen.find("y  Approve")!;
    return test.screen.cell(at.x, at.y).ink === "quiet";
  };
  expect(isDim()).toBe(false);
  await test.play("<escape>");
  expect(isDim()).toBe(true);
  await test.play("y");
  expect(test.screen.text()).toContain("Tab first, then y.");
  expect(scene.calls.some((call) => call.startsWith("decide"))).toBe(false);
  await test.play("<escape><enter>");
  expect(isDim()).toBe(false);
  await test.play("y");
  await test.pass(750);
  expect(scene.calls).toContain("decide accept");
});

it("takes y or nein and Enter in the box for what they mean", async () => {
  for (const [word, says, call] of [
    ["y", "Enter allows this once", "decide accept"],
    ["Nein", "Enter declines this", "decide decline"],
  ] as const) {
    const scene = asks.approval();
    const test = await open(scene);
    // No pause after a deliberate Tab.
    await test.play("<tab>", word);
    expect(test.screen.text()).toContain(says);
    await test.play("<enter>");
    expect(scene.calls).toContain(call);
    expect(scene.calls.some((each) => each.startsWith("redirect"))).toBe(false);
  }
});

it("takes the number of an answer from the box as well", async () => {
  const scene = scenes.plan();
  const test = await open(scene);
  await test.play("<tab>", "1");
  expect(test.screen.text()).toContain("Enter answers: Implement");
  await test.play("<enter>");
  expect(scene.calls).toContain("implement here");
});

it("shows a declined command as declined, with the words", async () => {
  const scene = asks.approval();
  const test = await open(scene);
  await test.play("<tab>", "Use the copy", "<enter>");
  const command = asks.COMMAND;
  const call = entry("tool", "20:59", {
    label: command,
    state: "failed",
    startedAt: at("20:59"),
    endedAt: at("21:00"),
    run: "1",
  });
  scene.change({ requests: [], running: false }, [
    behind(entry("fold", "20:58", { label: "Worked for 9s", run: "1" }), call),
    entry("message", "21:00", { text: "Fine.", run: "1" }),
  ]);
  await test.pass(0);
  expect(test.screen.text()).toContain("Worked for 9s, 1 declined");
  await test.play("<escape><up><enter>");
  expect(test.screen.text()).toMatch(/^ {3}You declined ssh backup/mu);
  expect(test.screen.text()).toContain("❯ Use the copy");
});

it("does not count a declined command among those that ran", async () => {
  const scene = asks.approval();
  const test = await open(scene);
  await test.play("n");
  await test.pass(1_500);
  const group = entry("work", "20:59", {
    label: "Ran 2 commands",
    state: "done",
    startedAt: at("20:59"),
    endedAt: at("21:00"),
    run: "1",
  });
  scene.change({ requests: [], running: false }, [group]);
  await test.pass(0);
  expect(test.screen.text()).toContain("Ran 1 command, 1 declined");
});

it("shows a declined change as declined and not as a fault", async () => {
  const scene = asks.approval();
  const [request] = scene.client.open(scene.client.overview.get().threads[0]!.ref).get().requests;
  scene.change({
    requests: [{ ...request, detail: "/home/user/scoreboard/src/math.ts" } as typeof request & {}],
  });
  const test = await open(scene);
  await test.play("n");
  await test.pass(1_500);
  scene.change({ requests: [], running: false }, [
    entry("tool", "20:59", {
      label: "Failed to edit src/math.ts",
      action: "edit",
      state: "failed",
      startedAt: at("20:59"),
      endedAt: at("21:00"),
      run: "1",
    }),
  ]);
  await test.pass(0);
  expect(test.screen.text()).toContain("You declined the edit of src/math.ts");
  expect(test.screen.text()).not.toContain("✗");
});

it("goes up through the queue before the sent messages", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "Start<enter>", "One<enter>", "Two<enter>");
  await test.play("<up>");
  expect(test.screen.text()).toContain("Edit the queued message");
  expect(test.screen.text()).toMatch(/━\n ❯ Two/u);
  await test.play("<up>");
  expect(test.screen.text()).toMatch(/━\n ❯ One/u);
  await test.play("!<enter>");
  expect(test.screen.text()).toMatch(/One! +queued/u);
  await test.play("<up><up><up>");
  expect(test.screen.text()).toMatch(/\n ❯ Start *\n/u);
});

it("copies the answer at the end and says what it copied", async () => {
  const test = await open(scenes.reading());
  await test.play("<escape>Gc");
  expect(test.screen.copied[0]).toMatch(/^Fixed\. The drift/u);
  expect(hints(test)).toMatch(/Answer copied, \d+ lines\./u);
});

describe("coming back", () => {
  const news = async (test: TestApp, back: string) => {
    await test.play("<ctrl+k>member<enter>", "Tell me more<enter>", "<escape><escape>");
    for (let step = 0; step < 60; step += 1) test.client.fake.step();
    await test.pass(0);
    await test.play(back);
  };
  it.each(["<enter>", "<ctrl+k>member<enter>"])("shows what is new with %s", async (back) => {
    const test = createTestApp();
    await news(test, back);
    expect(test.screen.text()).toContain("New since you left");
    // And the keys are in the box, wherever they were before.
    await test.play("next");
    expect(test.screen.text()).toContain("❯ next");
  });

  it("puts the line where somebody really left a turn that goes on", async () => {
    const steps = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, at) =>
        entry("message", "14:00", { text: `Step ${from + at}.` }),
      );
    const start = [
      entry("message", "13:59", { from: "you", text: "Do all of it" }),
      entry("fold", "13:59", { label: "Working" }),
      ...steps(0, 40),
    ];
    const scene = createScene(start, { thread: { running: true } });
    const test = await open(scene);
    for (const back of ["<enter>", "<ctrl+k>member<enter><ctrl+k>golden<enter>"]) {
      await test.play("<escape><escape>");
      start.push(...steps(start.length - 2, start.length));
      scene.change({}, [...start]);
      await test.pass(100);
      await test.play(back);
      const text = test.screen.text();
      const last = start.length - 3;
      // The end is on the screen, and the line stands below what was there before.
      expect(text).toContain(`Step ${last}.`);
      expect(text).toMatch(
        new RegExp(`Step ${last - 2}\\.\\s+New since you left[^S]+Step ${last - 1}\\.`, "u"),
      );
    }
    await test.play("<escape><escape>");
    scene.change({}, [...start, ...steps(44, 90)]);
    await test.pass(100);
    await test.play("<enter>");
    expect(test.screen.row(2)).toContain("New since you left");
    expect(test.screen.text()).toContain("Step 44.");
  });
});

describe("reading", () => {
  it("keeps still above the end while more arrives, and counts it", async () => {
    const test = createTestApp({ client: createFakeClient() });
    await test.play("<ctrl+k>golden<enter>", "Go on<enter>", "<escape><up><up><up>");
    const before = [3, 8, 14].map((y) => test.screen.row(y));
    for (let step = 0; step < 14; step += 1) test.client.fake.step();
    await test.pass(100);
    expect([3, 8, 14].map((y) => test.screen.row(y))).toEqual(before);
    expect(test.screen.text()).toMatch(/↓ \d+ more, End for latest/u);
    await test.play("G");
    expect(test.screen.text()).not.toContain("End for latest");
  });

  it("names only keys that work where the cursor is", async () => {
    const test = createTestApp({ client: createFakeClient() });
    await test.play("<ctrl+k>golden<enter>", "Go on<enter>", "<pageup><pageup>");
    expect(test.screen.text()).toMatch(/↓ \d+ more, End for latest/u);
    await test.play("<end>");
    expect(test.screen.text()).not.toMatch(/↓ \d+ more/u);
    await test.play("<pageup><pageup>", "a word");
    expect(test.screen.text()).toMatch(/↓ \d+ more, PgDn reads on/u);
    expect(test.screen.text()).not.toMatch(/Enter opens|End for/u);
    for (let page = 0; page < 9; page += 1) await test.play("<pagedown>");
    expect(test.screen.text()).not.toMatch(/↓ \d+ more/u);
    expect(test.screen.text()).toContain("❯ a word");
  });

  it("marks as seen only what was on the screen, in front", async () => {
    const scene = scenes.reading();
    const test = await open(scene);
    const seen = () => scene.calls.filter((call) => call.startsWith("seen")).length;
    expect(test.screen.row(2)).toContain("New since you left");
    expect(seen()).toBe(0);
    await test.send({ type: "focus", focused: false });
    await test.play("<pagedown>");
    expect(seen()).toBe(0);
    await test.send({ type: "focus", focused: true });
    expect(seen()).toBeGreaterThan(0);
  });

  it("opens the running group and folds it when it is done, unless somebody is in it", async () => {
    const call = entry("tool", "14:00", {
      label: "vp test",
      grouped: true,
      state: "running",
      startedAt: at("14:00"),
      endedAt: null,
    });
    const group = entry("work", "14:00", {
      label: "Running vp test",
      state: "running",
      startedAt: at("14:00"),
      endedAt: null,
    });
    const done = {
      ...group,
      label: "Ran 1 command",
      state: "done",
      endedAt: at("14:01"),
      revision: 9,
    };
    for (const inside of [false, true]) {
      const scene = createScene([behind(group, call)], { thread: { running: true } });
      const test = await open(scene);
      expect(test.screen.text()).toContain("Running vp test");
      if (inside) await test.play("<escape>");
      scene.change({}, [behind(done as typeof group, { ...call, state: "done" } as typeof call)]);
      await test.pass(100);
      expect(test.screen.text().includes("▾ Ran 1 command")).toBe(inside);
    }
  });

  it("finds words over the end of a row and in older pages", async () => {
    const test = await open(scenes.blocks());
    await test.play("<ctrl+f>Verein bekommt");
    expect(test.screen.text()).toContain("Find  1 of 1");
    const long = createTestApp();
    await long.play("<ctrl+k>alert rules<enter>", "<ctrl+f>group-7.");
    await long.pass(100);
    expect(long.screen.text()).toContain("rules/group-7.yml");
    await long.play("<escape>");
    expect(long.screen.text()).toContain("rules/group-100.yml");
  });
});

it("stops counting what ran when the machine went away", async () => {
  const scene = scenes.thread();
  const test = await open(scene);
  const running = () => /Running vp test.*/u.exec(test.screen.text())?.[0];
  scene.client.fake.disconnect(home(test));
  await test.pass(0);
  const before = running();
  await test.pass(30_000);
  expect(running()).toBe(before);
  expect(test.screen.text()).toContain("Reconnecting to homelab-dev");
});

it("does not say that it stopped once the agent works again", async () => {
  const you = entry("message", "14:00", { from: "you", text: "Go" });
  const scene = createScene([you], { thread: { running: true, runningSince: 1 } });
  const interrupt = async () => ({ ok: true as const });
  const test = createTestApp({
    client: { ...scene.client, open: (ref) => ({ ...scene.client.open(ref), interrupt }) },
  });
  await test.play(scene.keys, "<ctrl+c><ctrl+c>");
  await test.pass(100);
  // T3 says a moment later that nothing runs.
  scene.change({});
  expect(hints(test)).toContain("Stopped.");
  scene.change({ running: false });
  await test.pass(100);
  expect(hints(test)).toContain("Stopped.");
  scene.change({ running: true });
  await test.pass(100);
  expect(hints(test)).not.toContain("Stopped.");
});

it("goes to the first message of all, however many pages that takes, until a key is pressed", async () => {
  for (const stops of [false, true]) {
    const said = (from: number) =>
      Array.from({ length: 90 - from }, (_, at) =>
        entry("message", "14:00", { from: "you", text: `Message ${from + at}.` }),
      ).map((each, at) => ({ ...each, key: `message-${from + at}` }));
    const scene = createScene(said(60), { thread: { hasEarlier: true } });
    let from = 60;
    const loadEarlier = async () => {
      scene.change({ loadingEarlier: true });
      await new Promise<void>((resolve) => void test.app.clock.later(100, resolve));
      from -= 20;
      scene.change({ loadingEarlier: false, hasEarlier: from > 0 }, said(from));
      return { ok: true as const };
    };
    const test: TestApp = createTestApp({
      client: { ...scene.client, open: (ref) => ({ ...scene.client.open(ref), loadEarlier }) },
    });
    await test.play(scene.keys, "<escape>", "g");
    await test.pass(150);
    if (stops) await test.play("j");
    await test.pass(1_000);
    expect(from > 0).toBe(stops);
    expect(test.screen.text().includes("Message 0.")).toBe(!stops);
  }
});

it("selects text without bar, symbols and wraps, and a click selects nothing", async () => {
  const test = await open(scenes.reading());
  const from = test.screen.find("Fixed. The drift")!;
  const to = test.screen.find("stores when")!;
  await test.send(mouse("press", from.x, from.y));
  await test.send(mouse("drag", to.x + 5, to.y));
  await test.send(mouse("release", to.x + 5, to.y));
  expect(test.screen.text()).toContain("^C copies what is marked.");
  await test.play("<ctrl+c>");
  expect(test.screen.copied[0]).toMatch(/^Fixed\. The drift[^\n▎]* It now stores?$/u);
  test.screen.click(from.x, from.y);
  await test.pass(0);
  expect(test.screen.renderer.selection.text()).toBeNull();
  // The click put the bar there.
  expect(test.screen.row(from.y)[0]).toBe("▎");
});

describe("the box", () => {
  it("queues, edits and removes queued messages, stops, and goes on", async () => {
    const test = createTestApp();
    await test.play("<ctrl+k>member<enter>", "Start<enter>", "First<enter>", "Second<enter>");
    expect(test.screen.text()).toMatch(/First +queued\n.*Second +queued/u);
    await test.play("a draft", "<escape>", "e", "!<enter>");
    expect(test.screen.text()).toMatch(/Second! +queued/u);
    expect(test.screen.text()).toContain("   a draft");
    await test.play("<up>x");
    expect(test.screen.text()).not.toMatch(/First +queued/u);
    expect(test.screen.text()).toMatch(/▎❯ Second! +queued/u);
    await test.play("<ctrl+c><ctrl+c>");
    expect(test.screen.text()).toContain("Paused. 1 queued message waits");
    await test.play("<ctrl+r>");
    expect(test.screen.text()).not.toMatch(/Second! +queued/u);
  });

  it("sends later while offline, and everything once the machine is back", async () => {
    const test = createTestApp();
    await test.play("<ctrl+k>member<enter>");
    test.client.fake.disconnect(home(test));
    await test.play("Later<enter>");
    expect(test.screen.text()).toMatch(/❯ Later +not sent yet/u);
    test.client.fake.reconnect(home(test));
    await test.pass(100);
    expect(test.screen.text()).not.toContain("not sent yet");
    expect(test.screen.text()).toContain("Back");
  });

  it("puts a suggestion in only where it was asked for, also after a fast Enter", async () => {
    const client = createFakeClient();
    const test = createTestApp({ client });
    await test.play("<ctrl+k>member<enter>");
    // Typing in the first instant puts in the plain link.
    await import("../../ui/editor/convert.ts");
    await test.pass(0);
    // Everything in one go: Enter arrives before the files do.
    for (const letter of "See @keys") test.screen.type(letter);
    await test.play("<enter>");
    expect(test.screen.text()).toContain("❯ See @src/input/keys.ts");
    await test.play("and 5 $ more<enter>");
    expect(test.screen.text()).toContain("and 5 $ more");
    expect(hints(test)).toContain("Enter queue");
  });

  it("folds a long paste, and sends it in full", async () => {
    const scene = scenes.reading();
    const test = await open(scene);
    const long = Array.from({ length: 30 }, (_, index) => `row ${index}`).join("\n");
    await test.send(pasted(long));
    expect(test.screen.text()).toContain("[Text 1: 30 lines]");
    await test.play("<enter>");
    expect(scene.calls).toContain(`send ${long} send`);
  });

  it("brings back a refused text, and undo with a cursor only touches the text", async () => {
    const test = createTestApp();
    await test.play("<ctrl+k>golden<enter><escape>s", "<ctrl+k>member<enter>");
    await test.play("<ctrl+z>");
    const golden = test.app.overview().threads.find((row) => row.title.startsWith("Golden"));
    expect(golden?.shelf).toBe("settled");
    test.client.fake.failNext("send", "The server refused this message.");
    await test.play("Hello<enter>");
    expect(test.screen.text()).toMatch(/❯ Hello +not sent\n +The server refused/u);
  });
});
