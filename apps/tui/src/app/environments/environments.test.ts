import { expect, it } from "vite-plus/test";
import { answerSshQuestions } from "./ssh.ts";
import { createTestApp } from "../testing.ts";

it("adds a machine over SSH, asks for its password without showing it, and again after a wrong one", async () => {
  const test = createTestApp();
  answerSshQuestions(test.app);
  test.client.fake.sshAsks();
  await test.play("<ctrl+k>connect over ssh<enter>", "mathis@neu<enter>");
  expect(test.screen.text()).toContain("Password for mathis@neu");
  await test.play("wrong");
  expect(test.screen.text()).not.toContain("wrong");
  await test.play("<enter>");
  expect(test.screen.text()).toContain("That was not right. Try again.");
  await test.play("geheim<enter>");
  await test.play("<ctrl+k>environments<enter>");
  expect(test.screen.text()).toMatch(/mathis@neu .*Connected/u);
});

it("puts a way first, updates T3 Code after asking", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>environments<enter><enter>", "<down><enter>1");
  expect(test.screen.text()).toMatch(/Ways to it +Tailscale/u);
  await test.play("<down><down><enter>");
  expect(test.screen.text()).toContain("From 0.1.17 to 0.1.18.");
  await test.play("y");
  await test.play("<ctrl+k>environments<enter>");
  expect(test.screen.text()).toMatch(/homelab-dev +\d+ threads +0\.1\.18 +Connected/u);
});
