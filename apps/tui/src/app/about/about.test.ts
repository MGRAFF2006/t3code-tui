import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";

it.each([
  [60, 15],
  [80, 24],
] as const)("the versions at %ix%i, and the licences behind them", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  await test.play("<ctrl+k>about<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/about-${columns}x${rows}.txt`);
  await test.play("l");
  expect(test.screen.text()).toContain("Running from source");
  await test.play("<escape>");
  expect(test.screen.text()).toContain("This client");
});
