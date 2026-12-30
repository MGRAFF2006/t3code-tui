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

it("says what is left of a limit when the person wants that, and when it resets on their clock", async () => {
  const test = createTestApp({ size: [120, 40], settings: { limits: "left", clock: "12" } });
  await test.play(OPEN);
  expect(test.screen.text()).toMatch(/Claude, weekly +19 % left   resets Friday 9:00 PM/u);
  expect(test.screen.text()).toContain("used up");
});

it("counts another period, and an agent only after a yes", async () => {
  const test = createTestApp({ size: [120, 60] });
  await test.play(OPEN, "o", "1");
  expect(test.screen.text()).toContain("By hour");
  await test.play("nnn", "<enter>", "y");
  expect(test.screen.text()).toContain("OpenCode is counted.");
  expect(test.screen.text()).not.toContain("May T3 Code read");
});

it("takes a price for a model T3 knows none for, and gives it back", async () => {
  const test = createTestApp({ size: [120, 60] });
  await test.play(OPEN, "G");
  for (let row = 0; row < 40 && !test.screen.text().includes("sets what it costs"); row += 1)
    await test.play("k");
  await test.play("<enter>");
  expect(test.screen.text()).toContain("cost?");
  await test.play("<down><down><down><down><down><down><enter>");
  expect(test.screen.text()).toContain("It needs a price for input");
  await test.play("<up><up><up><up><up><enter>", "a lot<enter>");
  expect(test.screen.text()).toContain("Write a number like 0.30.");
  await test.play("<ctrl+u>0,3<enter>", "<down><enter>", "2<enter>");
  await test.play("<down><down><down><down><enter>");
  expect(test.screen.text()).toContain("$0.30 in, $2.00 out");
  await test.play("x");
  expect(test.screen.text()).not.toContain("$0.30 in");
  await test.play("<ctrl+z>");
  expect(test.screen.text()).toContain("$0.30 in");
});
