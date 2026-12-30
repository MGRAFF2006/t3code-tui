import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp } from "../testing.ts";

const OPEN = "<ctrl+k>workflows<enter>";

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const)("the pages at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  await test.play(OPEN);
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/runs-${columns}x${rows}.txt`);
  await test.play("<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/run-${columns}x${rows}.txt`);
});

it("answers a question, and asks why where the workflow wants to know", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "i", "3", "<enter>");
  expect(test.screen.text()).toContain("Write the reason.");
  await test.play("Not worth it<enter>");
  expect(test.screen.text()).toContain("Answered: Stop.");
  expect(test.screen.text()).not.toContain("1 needs you, ");
});

it("lets a paused run go on, and cancels only after a yes", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "j", "m", "go on<enter>");
  expect(test.screen.text()).toContain("Check of 2026-12-29 goes on.");
  await test.play("x", "n");
  expect(test.screen.text()).not.toContain("is cancelled.");
  await test.play("x", "y");
  expect(test.screen.text()).toContain("is cancelled.");
});

it.each([
  [60, 15],
  [80, 24],
] as const)(
  "says where the first one goes at %ix%i, with an example to copy",
  async (columns, rows) => {
    const fake = createFakeClient();
    const client: typeof fake = {
      ...fake,
      workflows: (environmentId) => {
        const all = fake.workflows(environmentId);
        return { ...all, get: () => ({ ...all.get(), runs: [], workflows: [] }) };
      },
    };
    const test = createTestApp({ size: [columns, rows], client });
    await test.play(OPEN);
    await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/none-${columns}x${rows}.txt`);
    await test.play("m", "example<enter>");
    expect(test.screen.text()).toContain("Example copied.");
  },
);
