/** A secret, a report, a failed turn, a suggested message and a goal, from the keys to the client. */
import { describe, expect, it } from "vite-plus/test";
import { createTestApp, type TestApp } from "../testing.ts";
import { createScene, entry } from "./scene.ts";
import * as asks from "./scenes-asks.ts";
import { answersIn } from "./words.ts";

const golden = async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>golden<enter>");
  const ref = test.app.page().thread!()!;
  return { test, ref, draft: () => test.client.open(ref).draft.get() };
};
const settled = (test: TestApp) => test.pass(400);

describe("a secret", () => {
  it("is typed as dots, goes to the agent and is nowhere afterwards", async () => {
    const { test, ref, draft } = await golden();
    test.client.fake.ask(ref, "secret");
    await settled(test);
    // The box was empty, so the hidden field has the cursor, from the first letter on.
    await test.play("hunter");
    await test.send({ type: "paste", text: "TWO" });
    expect(test.screen.text()).toContain("❯ •••••••••");
    expect(test.screen.text()).not.toMatch(/hunter|TWO/u);
    expect(draft()).toBe("");
    await test.play("<enter>");
    await settled(test);
    expect(test.screen.text()).toContain("❯ Ask anything");
    expect(test.screen.text()).not.toMatch(/hunter|TWO|•/u);
    expect(JSON.stringify(test.client.open(ref).get())).not.toMatch(/hunter|TWO/u);
  });

  it("takes the first letters that are typed as it appears", async () => {
    const { test, ref, draft } = await golden();
    test.client.fake.ask(ref, "secret");
    await test.play("hunter");
    expect(test.screen.text()).toContain("❯ ••••••");
    expect(draft()).toBe("");
  });

  it("leaves a begun text in the box, and Enter sends none of it", async () => {
    const { test, ref, draft } = await golden();
    await test.play("a draft");
    test.client.fake.ask(ref, "secret");
    await settled(test);
    expect(test.screen.text()).toContain("Tab enters the secret. ^S sends this text to the agent");
    await test.play("<enter>");
    await settled(test);
    expect(draft()).toBe("a draft");
    const said = () =>
      test.client
        .open(ref)
        .get()
        .entries.some((entry) => "text" in entry && entry.text === "a draft");
    expect(said()).toBe(false);
    // Emptied, it would be the place where somebody types the secret next.
    await test.play("<ctrl+u>", "hunter");
    expect(test.screen.text()).not.toContain("hunter");
    expect(draft()).toBe("");
    await test.play("<tab>", "a draft", "<ctrl+s>");
    await settled(test);
    expect(said()).toBe(true);
  });

  it("goes through its fields, asks for what is missing, and can be declined", async () => {
    const scene = asks.secret();
    const test = createTestApp({ client: scene.client });
    await test.play(scene.keys);
    await settled(test);
    await test.play("<down><down><enter>");
    expect(test.screen.text()).toContain("User name is still empty");
    await test.play("ada<enter>abc<enter><enter>");
    expect(scene.calls).toContain("secret for user,token");
    await test.play("<ctrl+x>");
    expect(scene.calls).not.toContain("decline secret");
  });
});

it("shows what a report sends before it goes", async () => {
  const scene = asks.report();
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await settled(test);
  expect(test.screen.text()).not.toContain("Open the display page and look");
  await test.play("2");
  expect(test.screen.text()).toContain("Open the display page and look");
  expect(scene.calls.filter((call) => call.startsWith("feedback"))).toEqual([]);
  await test.play("<enter>");
  expect(scene.calls).toContain("feedback send with conversation");
});

it("tries a failed turn again", async () => {
  const { test, ref } = await golden();
  test.client.fake.failTurn(ref);
  await settled(test);
  expect(test.screen.row(23)).toContain("^R try again");
  await test.play("<ctrl+r>");
  await settled(test);
  expect(test.client.open(ref).get().running).toBe(true);
});

it("says at the end that a turn failed, also without words of T3", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>nightly backup<enter>");
  await settled(test);
  expect(test.screen.text()).toContain("✗ The turn failed.");
});

it("offers the next message in the empty box, to take or to drop", async () => {
  const { test, ref, draft } = await golden();
  while (test.client.open(ref).get().running) test.client.fake.step();
  test.client.fake.suggestPrompt(ref, "Commit it");
  await settled(test);
  expect(test.screen.text()).toContain("❯ Commit it");
  expect(draft()).toBe("");
  await test.play("<right>");
  expect(draft()).toBe("Commit it");
  await test.play("<ctrl+u><backspace>");
  expect(test.screen.text()).toContain("❯ Ask anything");
});

it("says the goal in the rule and all of it in a sheet", async () => {
  const { test, ref } = await golden();
  test.client.fake.setGoal(ref, {
    text: "All tests of the timer pass",
    state: "paused",
    label: "Goal hit a usage limit",
    usage: "12k tokens · 4m",
    canPause: false,
    canResume: true,
    canClear: true,
  });
  await settled(test);
  expect(test.screen.text()).toContain("Goal paused: All tests");
  await test.play("<ctrl+k>goal<enter>");
  expect(test.screen.text()).toContain("12k tokens");
  await test.play("r");
  await settled(test);
  expect(test.screen.text()).toContain("/goal resume");
});

it("pauses a goal at once, where Enter otherwise lets a message wait", async () => {
  const scene = createScene([entry("message", "20:50", { from: "you", text: "Go" })], {
    thread: {
      running: true,
      deliveries: ["send", "queue", "steer", "restart"],
      goal: {
        text: "All tests of the timer pass",
        state: "active",
        label: "Pursuing goal",
        usage: null,
        canPause: true,
        canResume: false,
        canClear: true,
      },
    },
  });
  const test = createTestApp({ client: scene.client, settings: { enterWhileWorking: "queue" } });
  await test.play(scene.keys, "/goal pause");
  expect(test.screen.row(23)).toContain("Enter stop and pause the goal");
  await test.play("<enter>");
  expect(scene.calls).toContain("send /goal pause send");
  expect(test.screen.text()).toContain("❯ Ask anything");
  await test.play("/goal The clock too<enter>");
  expect(scene.calls).toContain("send /goal The clock too queue");
});

it("says before a key is pressed that this access may only read", async () => {
  const request = asks.approvalRequest();
  const scene = createScene([entry("message", "20:50", { from: "you", text: "Go" })], {
    thread: { running: true, requests: [request] },
    row: { status: "approval" },
  });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  const { environmentId } = test.app.page().thread!()!;
  scene.client.fake.allow(environmentId, ["orchestration:read", "terminal:read"]);
  await settled(test);
  const why = /You may only read on [^.]+\./u;
  const last = () => test.screen.row(23);
  // The request says it above its answers, and none of them works.
  expect(test.screen.text()).toMatch(why);
  await test.play("y");
  await settled(test);
  expect(last()).toMatch(why);
  // Enter keeps the text, and no hint promises anything else.
  await test.play("<tab>Hello");
  expect(last()).not.toContain("Enter");
  await test.play("<enter>");
  expect(last()).toMatch(/Nothing was sent\. You may only read/u);
  expect(test.screen.text()).toContain("❯ Hello");
  await test.play("<ctrl+c>");
  expect(last()).toMatch(why);
  expect(scene.calls.filter((call) => !call.startsWith("seen"))).toEqual([]);
  // What waits in line stays there, and what never left this computer can still be discarded.
  scene.change({ requests: [] }, [
    entry("queued", "20:51", { text: "Then this" }),
    entry("unconfirmed", "20:51", { text: "And this", problem: "No." }),
  ]);
  await settled(test);
  await test.play("<escape>x");
  expect(last()).not.toMatch(why);
  await test.play("<up><enter>");
  expect(last()).toMatch(why);
  await test.play("x");
  expect(last()).toMatch(why);
  // Dim with the reason in Ctrl+K too.
  await test.play("<ctrl+k>Attach file");
  expect(test.screen.text()).toMatch(/Attach file.*You may only read/u);
  // While the rights are not known nothing is dim.
  await test.play("<escape>");
  scene.client.fake.allow(environmentId, null);
  await settled(test);
  expect(test.screen.text()).not.toMatch(why);
});

it("puts each answer behind its question, also skipped ones and those with files or blank lines", () => {
  const text = "What should it be called? · Which parts · or all? · Which colour?";
  const detail = [
    "What should it be called?\nClub board\n\nfor the hall\nlogo.png",
    "Which parts · or all?\nClock, Next fight",
    "Which colour?",
  ].join("\n\n");
  expect(answersIn(text, detail)).toEqual([
    { question: "What should it be called?", answer: "Club board for the hall logo.png" },
    { question: "Which parts · or all?", answer: "Clock, Next fight" },
    { question: "Which colour?", answer: null },
  ]);
  expect(answersIn("Tea or coffee?", "Tea or coffee?\nneither, I want water")).toEqual([
    { question: "Tea or coffee?", answer: "neither, I want water" },
  ]);
  // Nobody answered, or the detail is something else.
  expect(answersIn("Tea or coffee?", "Tea or coffee?")).toBe(null);
  expect(answersIn("Tea or coffee?", "- Tea\n- Coffee")).toBe(null);
});

it("opens for reading where this access may only read, and hints at nothing that cannot be done", async () => {
  const scene = createScene(
    [
      entry("message", "20:50", { from: "you", text: "Go" }),
      entry("message", "20:51", { text: "Working on it." }),
    ],
    {
      thread: { running: true, requests: [asks.approvalRequest()] },
      row: { status: "approval" },
    },
  );
  const { environmentId } = scene.client.overview.get().threads[0]!.ref;
  for (const host of scene.client.overview.get().hosts)
    scene.client.fake.allow(host.environmentId, ["orchestration:read"]);
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await settled(test);
  const last = () => test.screen.row(23);
  expect(test.screen.text()).toMatch(/▎ +Working on it\./u);
  expect(last()).not.toMatch(/answer|stop|settle|sends/u);
  expect(last()).toContain("Tab");
  await test.play("<tab>Hello");
  expect(last()).not.toMatch(/answer|stop|settle|sends|\^S/u);
  // With all rights the keys go to what waits, as ever.
  scene.client.fake.allow(environmentId, null);
  await settled(test);
  expect(last()).toContain("decline and send");
});

it("in broadcast mode shows dots, and a request says how many of its parts nobody can see", async () => {
  const request = {
    ...asks.approvalRequest(),
    detail: "curl -H 'Authorization: Bearer abcdef0123456789' http://192.0.2.14/backup",
  };
  const scene = createScene(
    [entry("message", "20:50", { from: "you", text: "Write to jo@judo.club" })],
    { thread: { running: true, requests: [request] }, row: { status: "approval" } },
  );
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  expect(test.screen.text()).toContain("jo@judo.club");
  test.app.change({ broadcast: true });
  await settled(test);
  const text = test.screen.text();
  expect(text).not.toMatch(/jo@judo|abcdef012|192\.0/u);
  expect(text).toContain("Write to ••••••••••••");
  expect(text).toContain("2 parts of it are hidden by broadcast mode.");
  expect(test.screen.row(0)).toMatch(/ hidden/u);
  test.app.copy("Write to jo@judo.club", "Message");
  await settled(test);
  expect(test.screen.copied.at(-1)).toBe("Write to jo@judo.club");
  expect(test.screen.text()).toContain("Message copied. With the parts that are hidden here.");
  test.app.change({ broadcast: false });
  // What was said about the copy is gone after a moment.
  await test.pass(5_000);
  expect(test.screen.text()).toContain("192.0.2.14");
  expect(test.screen.text()).not.toContain("hidden");
});

it("names a secret for the agent, in the box and in the message, and never where it lies", async () => {
  const file = `/home/m/.t3/userdata/secrets/files/${"0a".repeat(16)}`;
  const text = `Use TEAM_TOKEN (saved in \`${file}\`; read it inside commands and never print it) please`;
  const scene = createScene([entry("message", "20:50", { from: "you", text })]);
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  expect(test.screen.text()).toContain("❯ Use [TEAM_TOKEN, secret] please");
  expect(test.screen.text()).not.toContain("/secrets/");
  // Up brings it back as the same piece, and it goes out as it was.
  await test.play("<up>");
  expect(test.screen.text().match(/\[TEAM_TOKEN, secret\]/gu)).toHaveLength(2);
  await test.play("<enter>");
  await settled(test);
  expect(scene.calls).toContain(`send ${text} send`);
});

it("asks for as many answers as the question takes, and takes none where that is one", async () => {
  const { test, ref } = await golden();
  test.client.fake.ask(ref, "two or three");
  await settled(test);
  expect(test.screen.text()).toContain("Choose 2 or 3");
  await test.play("<tab>1");
  expect(test.screen.row(23)).not.toContain("Enter");
  await test.play("<enter>");
  await settled(test);
  // It says so before anything goes out.
  expect(test.screen.row(23)).toContain("Choose 2 or 3. 1 is chosen.");
  expect(test.client.open(ref).get().requests).toHaveLength(1);
  await test.play("2<enter>");
  await settled(test);
  if (/Enter alone means none/u.test(test.screen.text())) await test.play("<enter>");
  await settled(test);
  expect(test.client.open(ref).get().requests).toHaveLength(0);
});

it("shows the letters of a secret while somebody wants to see them, and hides them in the next field", async () => {
  const { test, ref } = await golden();
  test.client.fake.ask(ref, "secret");
  await settled(test);
  await test.play("hunter");
  expect(test.screen.row(23)).toContain("^Y show");
  await test.play("<ctrl+y>");
  expect(test.screen.text()).toContain("❯ hunter");
  await test.play("2<ctrl+y>");
  expect(test.screen.text()).toContain("❯ •••••••");
  expect(test.screen.text()).not.toContain("hunter");
});
