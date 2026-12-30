/**
 * What was set up while a key was handled does not belong to that key (origin.ts). It comes an hour later as well, when
 * it says `anyway`, and a test that opens without saying so fails.
 */
import { expect, it } from "vite-plus/test";
import { createFakeClient, type FakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import type { App, Page } from "../types.ts";
import { answerSshQuestions } from "../environments/ssh.ts";
import { createTestApp } from "../testing.ts";

const question = { kind: "choose" as const, title: "Really?", answers: [] };
const page = (key: string, enter: () => void): Page => ({
  key,
  title: () => ({ text: key }),
  places: () => [key, "read"],
  hints: () => ["page.back"],
  status: () => ({ left: [], right: [] }),
  body: () => ({ above: 0, below: 0 }),
  moves: { enter },
});
/** Something is set up while Enter is handled. An hour later, on another page, it comes. */
async function anHourLater(setUp: (app: App) => () => void) {
  const test = createTestApp();
  let come = () => {};
  test.app.push(page("Enter", () => (come = setUp(test.app))));
  await test.play("<enter>");
  await test.play("<ctrl+k>golden<enter>");
  await test.pass(3_600_000);
  come();
  await test.pass(1_000);
  return test;
}

it("a question of ssh is asked, also when a key is what makes it come", async () => {
  const sshQuestions = createSignal<ReturnType<FakeClient["sshQuestions"]["get"]>>({
    questions: [],
  });
  const test = createTestApp({ client: { ...createFakeClient(), sshQuestions } });
  // Watched from a key on, and asked while another key is still at work.
  test.app.push(page("Enter", () => answerSshQuestions(test.app)));
  await test.play("<enter>", "<ctrl+k>golden<enter>");
  await test.pass(3_600_000);
  sshQuestions.set({
    questions: [{ id: "1", destination: "nas", prompt: "Password:", attempt: 1 }],
  });
  await test.pass(1);
  expect(test.screen.text()).toContain("SSH to nas");
});

it("a request that arrives is shown", async () => {
  const test = await anHourLater((app) => {
    const { ref } = app.rowOf(
      app.overview().threads.find(({ title }) => title.startsWith("Golden"))!.ref,
    )!;
    return () => (app.client as FakeClient).fake.ask(ref, "secret");
  });
  await test.pass(2_000);
  expect(test.screen.text()).toContain("Secret Needed");
});
it("a timer that was set then opens", async () => {
  const test = await anHourLater((app) => {
    app.clock.later(3_600_500, () => app.anyway(() => app.open(question)));
    return () => {};
  });
  expect(test.app.isFree()).toBe(false);
});
it("a page that waits for a machine comes", async () => {
  const test = await anHourLater((app) => {
    const stop = app.client.overview.subscribe(() => {
      stop();
      app.anyway(() => app.push(page("Arrived", () => {})));
    });
    return () => (app.client as FakeClient).fake.disconnect(app.overview().hosts[0]!.environmentId);
  });
  expect(test.app.page().key).toBe("Arrived");
});
it("whenFree opens", async () => {
  const test = await anHourLater((app) => {
    const stop = app.whenFree(() => {
      stop();
      app.anyway(() => app.open(question));
    });
    return () => {};
  });
  // It came when the palette was closed, over another page than the one it was set up on.
  expect(test.app.isFree()).toBe(false);
  expect(test.app.page().places()).toContain("conversation");
});

it.each([
  [
    "a signal",
    (app: App) => {
      const news = createSignal(0);
      news.subscribe(() => app.open(question));
      return () => news.set(1);
    },
  ],
  [
    "a timer",
    (app: App) => {
      app.clock.later(3_600_500, () => app.open(question));
      return () => {};
    },
  ],
] as const)("%s that opens without saying so is a mistake that shows", async (_what, setUp) => {
  await expect(anHourLater(setUp)).rejects.toThrow("Await it, or say app.anyway");
});
