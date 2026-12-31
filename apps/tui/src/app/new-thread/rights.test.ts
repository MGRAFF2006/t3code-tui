/** A permission belongs to the project and machine it was chosen for, wherever somebody comes from. */
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import { createTestApp, type TestApp } from "../testing.ts";

/** The laptop lets agents do everything, homelab-dev asks. */
async function two(
  laptop: RuntimeMode = "full-access",
  homelab: RuntimeMode = "approval-required",
) {
  const client = createFakeClient();
  const { hosts, projects } = client.overview.get();
  const [asks, free] = ["homelab-dev", "laptop"].map(
    (name) => hosts.find(({ label }) => label === name)!.environmentId,
  );
  client.fake.reconnect(free!);
  const defaults = new Map(
    [
      [asks!, homelab],
      [free!, laptop],
    ].map(([id, runtimeMode]) => [
      id as string,
      createSignal({
        runtimeMode: runtimeMode as RuntimeMode,
        runtimeModeFrom: "machine" as const,
        workspace: "project" as const,
      }),
    ]),
  );
  client.newThreadDefaults = (environmentId) => defaults.get(environmentId)!;
  // Whatever somebody comes from may do everything.
  for (const { ref } of client.overview.get().threads) {
    const handle = client.open(ref);
    await handle.setRuntimeMode("full-access");
    handle.close();
  }
  const test = createTestApp({ client, size: [120, 40] });
  const own = projects.find(({ environmentId }) => environmentId === asks)!;
  return { test, client, asks: asks!, free: free!, own };
}
const shown = (test: TestApp) => /Permissions +(\S+(?: \S+)*?) {2}/u.exec(test.screen.text())?.[1];
const started = async (test: TestApp) => {
  await test.play("Go<enter>");
  await test.pass(500);
  const ref = test.app.page().thread!()!;
  return test.client.open(ref).get().settings.runtimeMode;
};
const TO_HOMELAB = "<ctrl+o>scoreboard homelab-dev<enter>";
const TO_LAPTOP = "<ctrl+o>project laptop<enter>";

it.each([
  ["on the way", ["<ctrl+k>restore run<enter>", "<ctrl+n>", TO_HOMELAB]],
  ["with a text", ["<ctrl+k>restore run<enter>", "<ctrl+n>Go", TO_HOMELAB, "<ctrl+u>"]],
  ["there and back", ["<ctrl+k>golden<enter>", "<ctrl+n>", TO_LAPTOP, TO_HOMELAB]],
  [
    "there and back with a text",
    ["<ctrl+k>golden<enter>", "<ctrl+n>Go", TO_LAPTOP, TO_HOMELAB, "<ctrl+u>"],
  ],
  ["from an open thread of the project itself", ["<ctrl+k>golden<enter>", "<ctrl+n>"]],
  ["from its row in the list", ["/golden<enter>", "<escape>", "<escape>", "<ctrl+n>"]],
] as const)("full access does not come along %s", async (_, steps) => {
  const { test } = await two();
  for (const step of steps) await test.play(step);
  expect(shown(test)).toBe("Supervised");
  expect(await started(test)).toBe("approval-required");
});

it("is not remembered for a project where nobody chose it, also not from before 0.3", async () => {
  const { test, client, own } = await two();
  await test.play("<ctrl+k>restore run<enter>", "<ctrl+n>Look at it", TO_HOMELAB, "<escape>");
  test.app.stop();
  const old = { environmentId: own.environmentId, projectId: own.id, text: "Old text" };
  test.file.kept.write(
    "new-threads",
    JSON.stringify([
      {
        ...old,
        permissions: "full-access",
        model: null,
        several: [],
        mode: "default",
        workspace: null,
      },
    ]),
  );
  const next = createTestApp({ client, file: test.file, size: [120, 40] });
  await next.play("<ctrl+k>golden<enter>", "<ctrl+n>");
  expect(next.screen.text()).toContain("Old text");
  expect(next.screen.text()).toContain("Look at it");
  expect(shown(next)).toBe("Supervised");
});

it("holds where it was chosen by hand, also after a look at another project and a restart", async () => {
  const { test, client } = await two();
  await test.play("<ctrl+k>golden<enter>", "<ctrl+n>", "<ctrl+o>full access<enter>");
  await test.play(TO_LAPTOP, "<ctrl+o>supervised<enter>", TO_HOMELAB);
  expect(shown(test)).toBe("Full access");
  await test.play(TO_LAPTOP);
  expect(shown(test)).toBe("Supervised");
  await test.play(TO_HOMELAB, "Fix it", "<escape>");
  test.app.stop();
  const next = createTestApp({ client, file: test.file, size: [120, 40] });
  await next.play("<ctrl+k>golden<enter>", "<ctrl+n>");
  expect(shown(next)).toBe("Full access");
  // It was for this thread. The one after it begins as the project is set.
  await next.play("<enter>");
  await next.pass(500);
  await next.play("<ctrl+n>");
  expect(shown(next)).toBe("Supervised");
});

it("goes to none of several models by itself", async () => {
  const { test, client } = await two();
  const before = new Set(client.overview.get().threads.map(({ key }) => key));
  await test.play("<ctrl+k>restore run<enter>", "<ctrl+n>Compare", TO_HOMELAB);
  await test.play("<ctrl+k>send to several<enter>", "sonnet<enter>", "<escape>", "<enter>");
  await test.pass(500);
  const made = client.overview.get().threads.filter(({ key }) => !before.has(key));
  expect(made.map(({ ref }) => client.open(ref).get().settings.runtimeMode)).toEqual([
    "approval-required",
    "approval-required",
  ]);
});

it.each([
  ["full-access", "approval-required"],
  ["approval-required", "full-access"],
] as const)(
  "is never wider than the page said or the machine T3 chose allows: %s here, %s there",
  async (here, there) => {
    const { test, client, asks, free, own } = await two(there, here);
    const other = client.overview
      .get()
      .projects.find(({ environmentId }) => environmentId === free)!;
    await client.updateProject(other.environmentId, other.id, { title: own.title });
    await client.setPlacement({ on: true });
    await test.play("<ctrl+k>golden<enter>", "<ctrl+n>");
    expect(await started(test)).toBe("approval-required");
    expect(test.app.page().thread!()!.environmentId).toBe(free);
    // One chosen by hand is for the machine it was chosen for.
    await test.play(
      "<escape>",
      "<escape>",
      "<ctrl+k>golden<enter>",
      "<ctrl+n>",
      "<ctrl+o>full access<enter>",
    );
    expect(await started(test)).toBe("full-access");
    expect(test.app.page().thread!()!.environmentId).toBe(asks);
  },
);
