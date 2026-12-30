/** As whom T3 acts for a repository, and where that is changed. */
import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";

const OPEN = "<ctrl+k>code and issues<enter>";

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
] as const)("the pages at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  const shot = (name: string) =>
    expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/${name}-${columns}x${rows}.txt`);
  await test.play(OPEN);
  await shot("accounts");
  await test.play("<enter>");
  await shot("forge");
  await test.play("<escape>", "<down><down><enter>");
  await shot("tracker");
  await test.play("<enter>");
  await shot("teams");
});

it("an exception decides as whom a review goes out, and can be taken back", async () => {
  const test = createTestApp({ size: [120, 40] });
  const goesOut = () => /Comments, reviews and merges +(\S+)/u.exec(test.screen.text())?.[1];
  await test.play(OPEN);
  expect(goesOut()).toBe("judo-club");
  await test.play("<enter>", "<down><enter>", "judo-club/scoreboard<enter>", "someone<enter>");
  await test.play("<escape>");
  expect(goesOut()).toBe("someone");
  expect(test.screen.text()).toContain("The exception for judo-club/scoreboard says so.");
  // It leads to the row that decided it.
  await test.play("<enter>", "x", "<escape>");
  expect(goesOut()).toBe("judo-club");
});

it("a refused key is forgotten, and the rest of the form stays", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "<end><enter>", "<down><enter>");
  await test.play("<enter>", "judo.atlassian.net<enter>");
  await test.play("<down><enter>", "me@example.com<enter>", "<down><enter>", "wrong-key<enter>");
  expect(test.screen.text()).toMatch(/API token +••••/u);
  await test.play("<down><down><enter>");
  expect(test.screen.text()).toContain("Jira rejected the API token.");
  expect(test.screen.text()).toContain("me@example.com");
  expect(test.screen.text()).toMatch(/API token +not typed yet/u);
  expect(test.screen.text()).not.toContain("wrong-key");
});

it("the first team that is ticked gets the issues of agents", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "<down><down><enter>", "<enter>");
  await test.play("<enter>", "<down><enter>", "<up><enter>");
  expect(test.screen.text()).toContain("Read WEB, SCO");
  await test.play("<down><down><enter>");
  expect(test.screen.text()).toMatch(/scoreboard +WEB, SCO/u);
  expect(test.screen.text()).toContain("Issues of agents go to WEB, Website.");
});

it("Enter on the accounts leaves everything as it is, until another one is marked", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "<enter>", "<enter>");
  expect(test.screen.text()).toMatch(/▎ +judo-club +now/u);
  await test.play("<enter>");
  expect(test.screen.text()).toMatch(/judo-club, all of it +judo-club/u);
  // A new exception begins at whoever does it today.
  await test.play("<down><enter>", "judo-club/website<enter>");
  expect(test.screen.text()).toMatch(/▎ +judo-club +now/u);
});
