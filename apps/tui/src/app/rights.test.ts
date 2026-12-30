/** What may only be read says so before somebody has written anything for it. */
import { expect, it } from "vite-plus/test";
import { createTestApp } from "./testing.ts";

const WHY = /You may only read on/u;

it.each([
  ["a shell", "<enter>", "<ctrl+t>"],
  ["a file", "<enter><ctrl+p>timer.ts<enter>", "e"],
  ["a scheduled task", "<ctrl+k>scheduled tasks<enter>", "<enter>"],
  ["a browser tab", "<enter><ctrl+k>browser<enter>", "G<enter>"],
])("%s says why not, before anything is typed", async (_, way, key) => {
  const test = createTestApp({ size: [120, 40] });
  for (const { environmentId } of test.app.overview().hosts)
    test.client.fake.allow(environmentId, ["orchestration:read", "terminal:read"]);
  for (const part of way.split(/(?=<enter>)/u)) {
    await test.play(part);
    await test.pass(250);
  }
  const before = test.app.page().key;
  await test.play(key);
  await test.pass(100);
  expect(test.screen.text()).toMatch(WHY);
  expect(test.app.page().key).toBe(before);
  expect(test.app.isFree()).toBe(true);
});
