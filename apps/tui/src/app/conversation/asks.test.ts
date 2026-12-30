/** A secret, a report, a failed turn, a suggested message and a goal, from the keys to the client. */
import { describe, expect, it } from "vite-plus/test";
import { createTestApp, type TestApp } from "../testing.ts";
import * as scenes from "./scenes.ts";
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
    const scene = scenes.secret();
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
  const scene = scenes.report();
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
