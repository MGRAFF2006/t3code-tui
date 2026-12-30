/** Where letters are text the rule above the cursor is thick, and nowhere else a prompt is to be seen. */
import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";

const OPEN = "<ctrl+k>member<enter>";

it("is thick over the box, thin while reading, and thick again over a filter", async () => {
  const test = createTestApp({ size: [80, 24] });
  expect(test.screen.text()).not.toMatch(/━|❯/u);
  await test.play(OPEN);
  expect(test.screen.text()).toMatch(/━ Opus.*\n ❯ Ask anything/u);
  await test.play("<escape>");
  expect(test.screen.text()).toMatch(/─ Opus.*\n {3}Tab to write/u);
  expect(test.screen.text()).not.toContain("━");
  await test.play("<ctrl+k>");
  expect(test.screen.text()).toMatch(/━ \d+ of \d+ ?\n ❯ /u);
  await test.play("<escape><escape>", "f", "timer");
  expect(test.screen.text()).toMatch(/━ \d of \d+ ?\n ❯ timer/u);
  await test.play("<tab>");
  expect(test.screen.text()).not.toMatch(/━|❯/u);
});

it("beside the list the box says which key leads there, and that key does", async () => {
  const test = createTestApp({ size: [160, 40] });
  await test.play(OPEN, "a thought", "<escape>");
  test.app.toList();
  await test.pass(1);
  expect(test.screen.text()).not.toMatch(/━/u);
  // What was written stands there, quiet.
  expect(test.screen.text()).toMatch(/│ {3,}a thought/u);
  await test.play("<tab>", " more");
  expect(test.screen.text()).toContain("❯ a thought more");
});
