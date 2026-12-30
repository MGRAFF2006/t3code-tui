import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";

it("rewinds to a message of yours, but not over a text that is in the box", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "Halb fertig");
  await test.play("<ctrl+k>rewind conv<enter>");
  expect(test.screen.text()).toContain("Send or clear what is in the box first");
  await test.play("<escape><ctrl+u>");
  await test.play("<ctrl+k>rewind conv<enter>", "keep the filter<enter>");
  expect(test.screen.text()).toContain("This message and its answer leave the thread.");
  await test.play("1");
  expect(test.screen.text()).toContain("❯ And keep the filter?");
  expect(test.screen.text()).not.toContain("The filter is a form now");
});

it("forks and brings the result back to the thread it came from", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "<ctrl+k>fork thread<enter>");
  const fork = test.app.openKey();
  await test.play("<ctrl+k>merge back<enter>");
  expect(test.app.openKey()).not.toBe(fork);
  expect(test.screen.row(0)).toContain("Move member list to server rendering");
});
