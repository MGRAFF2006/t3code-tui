import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp } from "../testing.ts";
import { isPromptLink } from "./open.ts";

const link = (query: string) => `https://app.t3.codes/new?${query}`;
const open = async (test: ReturnType<typeof createTestApp>, address: string) => {
  await test.play("<ctrl+k>open a prompt link<enter>");
  await test.send({ type: "paste", text: address });
  await test.play("<enter>");
  await test.pass(100);
};

it("puts the text behind what was begun in the project of the repository, and sends nothing", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>golden<enter><ctrl+n>", "Mine");
  await test.pass(400);
  await open(test, link("prompt=Fix%20it&repo=judo-club/scoreboard"));
  expect(test.screen.text()).toContain("New thread");
  expect(test.screen.text()).toMatch(/❯ Mine\n\s*\n\s*Fix it/u);
  expect(test.client.overview.get().threads.some(({ title }) => title.includes("Fix it"))).toBe(
    false,
  );
});

it("says that it took characters out which nobody can see", async () => {
  const test = createTestApp();
  await open(test, link(`prompt=${encodeURIComponent("Clean​ up​")}&repo=a/scoreboard`));
  expect(test.screen.text()).toContain("Clean up");
  expect(test.screen.text()).toContain("2 characters that nobody can see were taken out");
});

it("asks where to write when no machine has the repository, and refuses other links", async () => {
  const test = createTestApp();
  await open(test, link("prompt=Fix%20it&repo=owner/other"));
  expect(test.screen.text()).toContain("No machine has a project of this repository.");
  await test.play("2");
  await test.pass(100);
  expect(test.screen.text()).toContain("❯ Fix it");
  expect(isPromptLink("https://app.t3.codes/threads/env/thread")).toBe(false);
  expect(isPromptLink("https://app.t3.codes/pair#token")).toBe(false);
  expect(isPromptLink("t3code://new?prompt=x")).toBe(true);
});

it("copies the text of the box, or the marked message, with the repository when wanted", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>golden<enter>", "Look at the clock");
  await test.play("<ctrl+k>copy prompt link<enter>");
  await test.pass(100);
  expect(test.screen.copied.at(-1)).toBe(link("prompt=Look+at+the+clock"));
  await test.play("<ctrl+k>copy prompt link with rep<enter>");
  await test.pass(100);
  expect(test.screen.copied.at(-1)).toContain("repo=humunkulud%2Fscoreboard");
});

it("puts no new thread in front of whoever went on while the link was read", async () => {
  const fake = createFakeClient();
  let letGo = () => {};
  const client: typeof fake = {
    ...fake,
    readPromptLink: async (...given) => {
      await new Promise<void>((resolve) => (letGo = resolve));
      return fake.readPromptLink(...given);
    },
  };
  const test = createTestApp({ client });
  await open(test, link("prompt=Fix%20it&repo=judo-club/scoreboard"));
  await test.play("<ctrl+k>golden<enter>", "half a sentence");
  letGo();
  await test.pass(100);
  expect(test.app.page().places()).toContain("conversation");
  expect(test.screen.text()).toContain("half a sentence");
  expect(test.screen.text()).toContain("Open the link again.");
});
