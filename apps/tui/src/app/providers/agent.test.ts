/** The settings of an agent, its models, and adding another one. */
import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp } from "../testing.ts";

const OPEN = "<ctrl+k>providers<enter>";

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
] as const)("the pages at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  const shot = (name: string) =>
    expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/${name}-${columns}x${rows}.txt`);
  await test.play(OPEN, "<enter>");
  await shot("agent");
  await test.play("f", "models", "<enter>");
  await shot("models");
  await test.play("<escape><escape>", "f", "proxy", "<enter>");
  await shot("variable");
});

it("keeps a secret without ever showing it, and asks before it goes", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "<enter>", "f", "api key", "<enter>");
  expect(test.screen.text()).toContain("Where does the API key come from?");
  await test.play("type", "<enter>", "sk-made-up");
  expect(test.screen.text()).not.toContain("made-up");
  await test.play("<enter>");
  expect(test.screen.text()).toContain("API key is kept.");
  expect(test.screen.text()).toMatch(/API key +••••/u);
  await test.play("<enter>", "club", "<enter>", "nonsense<enter>");
  expect(test.screen.text()).toContain("op://");
  expect(test.screen.text()).toContain("nonsense");
  await test.play("<ctrl+u>", "op://vault/item/field<enter>");
  expect(test.screen.text()).toMatch(/API key +from Club/u);
  await test.play("x");
  expect(test.screen.text()).toContain("Nobody can bring it back.");
  await test.play("y");
  expect(test.screen.text()).toMatch(/API key +none/u);
});

it("a kept secret has to be typed again before its variable gets another name", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "<enter>", "f", "team_token", "<enter>", "<enter>");
  expect(test.screen.text()).toContain("Type the value again first.");
  await test.play("<escape>");
  await test.play("f", "<ctrl+u>add variable", "<enter>", "<enter>", "CLUB<enter>", "<down><down>");
  await test.play("<enter>", "yes please<enter>", "<down><enter>");
  expect(test.screen.text()).toContain("CLUB is kept.");
});

it("stars, hides, adds and removes models, and the bar stands where one goes on", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "<enter>", "f", "offered", "<enter>");
  const marked = () => /▎ *(\S+ \S+)/u.exec(test.screen.text())![1];
  await test.play("j");
  const hidden = marked();
  await test.play("j");
  const next = marked();
  await test.play("<up>", "v");
  expect(test.screen.text()).toContain("is hidden.");
  expect(marked()).toBe(next);
  expect(test.screen.text()).toContain("2 hidden");
  await test.play("<ctrl+z>");
  expect(test.screen.text()).toContain("1 hidden");
  expect(marked()).toBe(hidden);
  await test.play("f", "club", "<enter>");
  expect(test.screen.text()).toContain("Club tuned is a favourite.");
  await test.play("v");
  expect(test.screen.text()).toContain("One of your own is always offered.");
  await test.play("<escape>", "G", "<enter>", "tiny<enter>", "Tiny one<enter>");
  expect(test.screen.text()).toContain("Tiny one is added.");
  // The bar went to a new row, and keys rest for a moment then.
  await test.pass(500);
  await test.play("x", "y");
  expect(test.screen.text()).toContain("Tiny one is removed.");
});

it("adds a second account with a folder of its own and goes on to the sign-in", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client, size: [120, 40] });
  await test.play("<ctrl+k>another agent<enter>", "claude<enter>");
  expect(test.screen.text()).toContain("Name of the new Claude");
  await test.play("<ctrl+u>Work<enter>");
  expect(test.screen.text()).toContain("shares the sign-in of Claude");
  expect(test.screen.text()).toContain("~/.claude-work");
  await test.play("<enter>");
  await test.pass(50);
  expect(test.screen.text()).toContain("Sign in to Work");
});

it("adds an agent of others after a question, and makes a thread of a session it kept", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play("<ctrl+k>another agent<enter>", "registry<enter>", "owl<enter>");
  expect(test.screen.text()).toContain("made by Owl Labs");
  expect(test.screen.text()).toContain("with your rights.");
  await test.play("y");
  await test.pass(50);
  await test.play("<escape>", "<ctrl+k>providers<enter>", "<home>jjjjj", "m", "settings of<enter>");
  await test.play("f", "own sessions", "<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot("screens/sessions-120x40.txt");
  await test.play("j", "<enter>");
  expect(test.screen.text()).not.toContain("Sessions of Night Owl");
});

it("turns an agent off for one project alone", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "<enter>", "f", "in projects", "<enter>", "scoreboard<enter>", "3");
  expect(test.screen.text()).toContain("off, only here");
  await test.play("<escape>");
  expect(test.screen.text()).toMatch(/In projects +off in 1/u);
  await test.play("x");
  expect(test.screen.text()).toMatch(/In projects +as here/u);
});
