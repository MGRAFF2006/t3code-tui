/** What the bottom row says when several things go on at once. */
import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import { createTestApp } from "../testing.ts";

it("says every new notice of a machine, and the same one only once", async () => {
  const client = createFakeClient();
  const overview = createSignal(client.overview.get());
  const test = createTestApp({ client: { ...client, overview } });
  const say = async (notice: string | null) => {
    const { hosts, ...rest } = overview.get();
    overview.set({
      ...rest,
      hosts: hosts.map((host, index) => (index === 0 ? { ...host, notice } : host)),
    });
    await test.pass(100);
  };
  await say("The disk is nearly full.");
  expect(test.screen.text()).toContain("The disk is nearly full.");
  await test.pass(10_000);
  await say(null);
  await say("The disk is nearly full.");
  expect(test.screen.text()).not.toContain("The disk is nearly full.");
  await say("A newer version is there.");
  expect(test.screen.text()).toContain("A newer version is there.");
});

it("goes on saying what is still on its way when something else is done", async () => {
  const test = createTestApp();
  const ends: Array<() => void> = [];
  const work = () => new Promise<void>((resolve) => ends.push(resolve));
  void test.app.busy("First", work());
  void test.app.busy("Second", work());
  expect(test.app.working()).toBe("Second");
  ends[1]!();
  await test.pass(10);
  expect(test.app.working()).toBe("First");
  ends[0]!();
  await test.pass(10);
  expect(test.app.working()).toBeNull();
});
