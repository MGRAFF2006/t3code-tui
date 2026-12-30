import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";

const OPEN = "<ctrl+k>usage<enter>";

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const)("the page at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  await test.play(OPEN);
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/usage-${columns}x${rows}.txt`);
  await test.play("G");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/days-${columns}x${rows}.txt`);
});

it("asks before a saved reset is used, and shows the cleared limits", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "n", "<enter>");
  expect(test.screen.text()).toContain("It cannot be undone.");
  expect(test.screen.text()).toContain("used up");
  await test.play("y");
  expect(test.screen.text()).toContain("Reset applied.");
  expect(test.screen.text()).not.toContain("used up");
});

it("counts another period, and an agent only after a yes", async () => {
  const test = createTestApp({ size: [120, 60] });
  await test.play(OPEN, "o1");
  expect(test.screen.text()).toContain("By hour");
  await test.play("nn", "<enter>", "y");
  expect(test.screen.text()).toContain("OpenCode is counted.");
  expect(test.screen.text()).not.toContain("May T3 Code read");
});
