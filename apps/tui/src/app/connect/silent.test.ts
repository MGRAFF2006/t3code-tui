/** What stands where the threads would be while no machine answers. */
import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import type { Host } from "../../client/types.ts";
import { createTestApp } from "../testing.ts";

const WHY = "Nothing answers at its address.";

/** Known machines without a single thread, as after the first start of this program. */
function machines(names: ReadonlyArray<string>, size: readonly [number, number] = [80, 24]) {
  const client = createFakeClient();
  const all = client.overview.get();
  const hosts = names.map((label, index): Host => ({
    ...all.hosts[index]!,
    label,
    local: false,
    phase: "connecting",
    problem: null,
    signIn: false,
  }));
  const overview = createSignal({
    ...all,
    hosts,
    threads: [],
    projects: [],
    freshness: "cached" as typeof all.freshness,
  });
  const older = createSignal({ ...client.older.get(), count: 0 });
  // The machines are only read when a page asks for them.
  const lateMachines = (): ReturnType<typeof client.machines> => {
    const real = client.machines();
    const list = createSignal<ReturnType<typeof real.get>>({
      ...real.get(),
      machines: [],
      loading: true,
    });
    queueMicrotask(() => list.set(real.get()));
    return { ...real, get: list.get, subscribe: list.subscribe };
  };
  const test = createTestApp({
    client: { ...client, overview, older, machines: lateMachines },
    size,
  });
  const become = async (more: Partial<Host>, only?: string) => {
    const now = overview.get();
    overview.set({
      ...now,
      hosts: now.hosts.map((host) =>
        only === undefined || host.label === only ? { ...host, ...more } : host,
      ),
      freshness: more.phase === "connected" ? "live" : now.freshness,
    });
    await test.pass(100);
  };
  const failed: Partial<Host> = {
    phase: "reconnecting",
    problem: "tatami does not answer. T3 is trying again.",
    silence: WHY,
  };
  return { test, become, failed, text: () => test.screen.text() };
}

it("says that the only machine does not answer once that takes long, why, and what Enter does", async () => {
  const { test, become, failed, text } = machines(["tatami"]);
  await test.pass(3_000);
  await become(failed);
  // Most are there a moment later.
  expect(text()).toContain("Connecting to tatami");
  expect(text()).not.toContain("does not answer");
  await test.pass(8_000);
  expect(text()).toContain("tatami does not answer yet.");
  expect(text()).toContain(WHY);
  expect(text()).toContain("It is tried again by itself.");
  expect(text()).not.toContain("Connecting to");
  // Its reason can change, and something there may answer after all.
  await become({ silence: "A proxy may stop it.", answers: true });
  expect(text()).toContain("tatami is not connected yet.");
  await become({ silence: WHY, answers: false });
  expect(text()).toContain("tatami does not answer yet.");
  await test.play("<enter>");
  expect(text()).toContain("Environments");
  expect(text()).toContain("Ways to it");
  await test.play("<escape>", "<escape>");
  expect(text()).toContain("tatami does not answer yet.");
  await become({ phase: "connected", problem: null, silence: null });
  expect(text()).toContain("No threads yet.");
});

it("says at once when the machine refuses, and does not promise another try", async () => {
  const { become, text } = machines(["tatami"]);
  await become({ phase: "blocked", problem: "tatami refused the connection." });
  expect(text()).toContain("tatami refused the connection.");
  expect(text()).toContain("Enter shows more.");
  expect(text()).not.toContain("again by itself");
});

it("waits while the first try is still on its way, however long", async () => {
  const { test, text } = machines(["tatami"]);
  await test.pass(14_000);
  expect(text()).toContain("Connecting to tatami");
});

it("leaves the page alone while another machine is connected or can still come", async () => {
  const { test, become, failed, text } = machines(["tatami", "dojo"]);
  await become(failed, "tatami");
  await test.pass(12_000);
  expect(text()).toContain("Connecting to dojo");
  await become({ phase: "connected" }, "dojo");
  expect(text()).toContain("No threads yet.");
  expect(text()).not.toContain("does not answer");
  expect(test.screen.row(0)).toContain("tatami reconnecting");
  await become(failed, "dojo");
  await test.pass(12_000);
  expect(text()).toContain("None of your 2 machines is connected.");
  await test.play("<enter>");
  expect(text()).toContain("Environments");
});

it("fits into a small window", async () => {
  const { test, become, failed, text } = machines(["tatami"], [44, 12]);
  await become(failed);
  await test.pass(12_000);
  expect(text()).toContain("tatami does not answer yet.");
  expect(text()).toContain("^R tries it now.");
});
