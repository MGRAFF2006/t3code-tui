import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";

it("opens for the thread that is marked in the list, with its name", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+o>");
  await test.pass(100);
  expect(test.screen.text()).toContain("Options of “Größere Anzeige");
  await test.play("plan<enter>");
  await test.pass(100);
  expect(test.app.page().key).toBe("threads");
  await test.play("<enter>");
  await test.pass(100);
  expect(test.screen.text()).toMatch(/Supervised, Plan|Plan, |, Plan/u);
});

it("Tab takes a row and stays, with an empty line, and Enter takes the last one", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+n>", "<ctrl+o>", "sonnet<tab>");
  expect(test.app.isFree()).toBe(false);
  expect(test.screen.text()).toMatch(/❯ (?!sonnet)/u);
  expect(test.screen.text()).toMatch(/✓ .*Sonnet/u);
  await test.play("supervised<enter>");
  expect(test.app.isFree()).toBe(true);
  expect(test.screen.text()).toMatch(/Sonnet[^\n]*/u);
});
