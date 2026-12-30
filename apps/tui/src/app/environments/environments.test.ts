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
  await test.play("<down><down><down><down><enter>");
  expect(test.screen.text()).toContain("From 0.1.17 to 0.1.18.");
  await test.play("y");
  await test.play("<ctrl+k>environments<enter>");
  expect(test.screen.text()).toMatch(/homelab-dev +\d+ threads +0\.1\.18 +Connected/u);
});

it("links a machine with the access that was chosen, and moves a thread to a linked one", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>environments<enter>m", "link<enter>", "homelab<enter>1");
  expect(test.screen.text()).toContain("Read only");
  await test.play("5");
  expect(test.screen.text()).toContain("may work on homelab now: Full access.");
  await test.play("<escape><ctrl+k>member<enter>", "<ctrl+k>another environment<enter>");
  expect(test.screen.text()).toMatch(/nas +No project there/u);
  await test.play("homelab<enter>y");
  await test.play("<ctrl+k>open the thread on");
  expect(test.screen.text()).toContain("Open the thread on homelab");
});

it("lets one more client in with a link, and takes it back", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+k>environments<enter>m", "who may<enter>", "let one<enter>1");
  expect(test.screen.text()).toMatch(/https?:\/\//u);
  expect(test.screen.text()).toContain("Works once, until");
  await test.play("<escape>m", "who may<enter>", "without<enter>y");
  await test.play("m", "who may<enter>");
  expect(test.screen.text()).not.toContain("without a name");
});

it("never takes away the access of this terminal", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+k>environments<enter>m", "who may<enter>");
  expect(test.screen.text()).toMatch(/this terminal/u);
});

it("opens a port of another machine here, by its number, and closes it again", async () => {
  const test = createTestApp({ size: [100, 30] });
  test.client.fake.reconnect(test.client.overview.get().hosts[1]!.environmentId);
  await test.play("<ctrl+k>environments<enter><down>m", "ports<enter>", "4321<enter>");
  await test.play("m", "ports<enter>", "4321");
  expect(test.screen.text()).toMatch(/4321 +http:\/\/localhost:4321 +open here/u);
  await test.play("<enter>x", "m", "ports<enter>", "4321");
  expect(test.screen.text()).not.toContain("open here");
});
