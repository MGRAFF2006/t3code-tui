/** The first screen after a machine was set up anew: its old access is worth nothing. */
import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import type { KnownMachine } from "../../client/areas/known/types.ts";
import { runSetup } from "../../client/areas/known/setup.ts";
import { createSignal } from "../../client/signal.ts";
import type { Host } from "../../client/types.ts";
import { createTestApp } from "../testing.ts";
import { noteWork } from "./known.ts";

const PROBLEM = "Another T3 Code answers at the address of homelab-dev. Connect it again.";

/** The laptop answers, homelab-dev was set up anew. `open`: threads of both are in the list. */
function morning(open: boolean, more: Partial<Host> = {}) {
  const client = createFakeClient();
  const all = client.overview.get();
  const hosts = all.hosts.map((host) =>
    host.label === "homelab-dev"
      ? {
          ...host,
          local: false,
          phase: "blocked" as const,
          replaced: true,
          problem: PROBLEM,
          ...more,
        }
      : { ...host, local: true, phase: "connected" as const, problem: null },
  );
  const threads = all.threads.filter(
    ({ shelf, hostLabel }) => open || (shelf === "settled" && hostLabel !== "homelab-dev"),
  );
  const overview = createSignal({ ...all, hosts, threads, freshness: "live" as const });
  const known = client.knownMachines();
  const { environmentId } = hosts.find(({ label }) => label === "homelab-dev")!;
  const refused: KnownMachine = {
    id: `link:${environmentId}`,
    name: "homelab-dev",
    before: true,
    ways: [],
  };
  const machines = createSignal({ ...known.get(), machines: [refused] });
  const test = createTestApp({
    client: {
      ...client,
      overview,
      knownMachines: () => ({ ...known, get: machines.get, subscribe: machines.subscribe }),
    },
    size: [100, 24],
  });
  const again = () => overview.set({ ...overview.get() });
  return { test, again, text: () => test.screen.text() };
}

it("says on the first screen that a machine needs new access, and with which key, also where work was found before", async () => {
  const { test, again, text } = morning(false);
  noteWork(test.app);
  again();
  await test.pass(100);
  expect(text()).toContain("Nothing is open on laptop.");
  expect(text()).toMatch(/homelab-dev needs new access +a connect it/u);
  expect(text()).not.toContain("offline");
  await test.play("a");
  expect(text()).toContain("Connect a machine");
});

it("says it while its threads from before still stand there", async () => {
  const { test, text } = morning(true);
  await test.pass(100);
  expect(text()).toMatch(/homelab-dev needs new access +a connect it/u);
  expect(text()).toContain("No access");
  expect(text()).not.toContain("Offline");
  // Its threads are in the list, so the title still names it, and says no second thing about it.
  expect(test.screen.row(0)).toContain("homelab-dev, laptop");
  expect(test.screen.row(0)).not.toMatch(/offline|reconnecting/u);
});

it("offers new access and not another try, and never signs in to this computer for another one", async () => {
  const { test, text } = morning(true, { replaced: false, signIn: true });
  await test.play("<ctrl+r>");
  expect(text()).toContain("Connect a machine");
  expect(text()).not.toContain("Signed in");
});

it("says what was searched when nothing matches, to its end", async () => {
  const { test, text } = morning(true);
  await test.play("<ctrl+k>", "zfsvdevs");
  await test.pass(1_000);
  const words = text().replaceAll(/\s+/gu, " ");
  expect(words).toContain("No thread and no command matches.");
  expect(words).toContain("Messages that an agent or a script sent are not searched by T3.");
  expect(words).toContain(
    "homelab-dev is not connected, so only the titles from there were searched.",
  );
  await test.play("<ctrl+u>", ">zfsvdevs");
  await test.pass(1_000);
  expect(text()).toContain("No command matches.");
});

it("takes a machine of the same name for the one from before only after a yes", async () => {
  const client = createFakeClient({ away: "answers" });
  const said: boolean[] = [];
  const connectKnown: typeof client.connectKnown = () =>
    runSetup(async (setup) => {
      const yes = await setup.ask({ kind: "anew", machine: "homelab-dev", host: "lab" });
      said.push(yes);
      setup.fail({
        kind: "other",
        text: "The test ends here.",
        addresses: [],
        older: null,
        left: [],
      });
    });
  const test = createTestApp({ client: { ...client, connectKnown }, size: [80, 24] });
  const text = () => test.screen.text().replaceAll(/\s+/gu, " ");
  await test.play("a", "<enter>");
  await test.pass(100);
  expect(text()).toContain("Is this homelab-dev, set up anew?");
  expect(text()).toContain("Say no if another machine only has the same name");
  await test.play("n");
  await test.pass(100);
  expect(said).toEqual([false]);
  expect(text()).toContain("Stopped connecting to homelab-dev.");
  await test.play("a", "<enter>");
  await test.pass(100);
  await test.play("y");
  await test.pass(100);
  expect(said).toEqual([false, true]);
});
