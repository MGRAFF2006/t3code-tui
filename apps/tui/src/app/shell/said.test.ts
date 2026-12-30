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

/** One connected machine, which goes and comes when it is told to. */
const oneMachine = () => {
  const client = createFakeClient();
  const all = client.overview.get();
  const { environmentId, label } = all.hosts.find(({ phase }) => phase === "connected")!;
  const threads = all.threads.filter(({ ref }) => ref.environmentId === environmentId);
  const hosts = all.hosts.filter((host) => host.environmentId === environmentId);
  const overview = createSignal({ ...all, hosts, threads });
  const test = createTestApp({ client: { ...client, overview }, size: [100, 30] });
  const become = async (phase: "connected" | "reconnecting", then = 6_000) => {
    overview.set({ ...overview.get(), hosts: hosts.map((host) => ({ ...host, phase })) });
    await test.pass(then);
  };
  return { test, label, become, last: () => test.screen.row(29) };
};

it("takes a refusal away once its reason is gone", async () => {
  const { test, label, become, last } = oneMachine();
  await become("reconnecting");
  await test.play("s");
  expect(last()).toContain(`${label} is not connected.`);
  // It stays as long as it is true.
  await test.pass(20_000);
  expect(last()).toContain(`${label} is not connected.`);
  await become("connected");
  expect(last()).not.toContain("is not connected");
});

it("offers again what failed because the machine was away, once it is back", async () => {
  const { test, label, become, last } = oneMachine();
  await become("reconnecting");
  let tries = 0;
  test.app.fail(`${label} is not connected. Wait for it or press retry.`, () => (tries += 1));
  await become("connected", 1_000);
  expect(last()).toContain(`${label} is back.   ^R tries again`);
  await test.play("<ctrl+r>");
  expect(tries).toBe(1);
});
