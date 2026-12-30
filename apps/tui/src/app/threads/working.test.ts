import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import type { ThreadRow } from "../../client/types.ts";
import { createTestApp } from "../testing.ts";
import { HOLD_MS } from "./working.ts";

/** Two machines that are there, with threads made to measure. */
const listOf = (
  statuses: ReadonlyArray<ThreadRow["status"]>,
  size: [number, number] = [80, 30],
) => {
  const client = createFakeClient();
  const all = client.overview.get();
  const hosts = all.hosts.map((host) => ({ ...host, phase: "connected" as const, problem: null }));
  const usual = all.threads[0]!;
  const row = (status: ThreadRow["status"], index: number): ThreadRow => ({
    ...usual,
    ref: { ...usual.ref, threadId: `t${index}` as ThreadRow["ref"]["threadId"] },
    key: `${usual.ref.environmentId}:t${index}`,
    title: `Thread ${index}`,
    status,
    shelf: "active",
    pinned: false,
    group: null,
    unread: false,
    woke: false,
    planReady: false,
    terminalRunning: false,
    runningSince: status === "working" ? 1_000 + index : null,
  });
  let now = [...statuses];
  const overview = createSignal({ ...all, hosts, threads: now.map(row) });
  const test = createTestApp({ client: { ...client, overview }, size });
  return {
    test,
    become: async (index: number, status: ThreadRow["status"]) => {
      now = now.map((each, at) => (at === index ? status : each));
      overview.set({ ...overview.get(), threads: now.map(row) });
      await test.pass(0);
    },
    titles: () =>
      [...test.screen.text().matchAll(/Thread (\d+)|Working \d+/gu)].map(([text]) => text),
    marked: () => test.screen.text().split("\n")[test.screen.find("▎")!.y]!,
  };
};

it("threads whose agent works stand in a part of their own, the newest turn first, and the rule counts them", async () => {
  const { test, titles } = listOf(["ready", "working", "input", "working"]);
  expect(titles()).toEqual(["Thread 0", "Thread 2", "Working 2", "Thread 3", "Thread 1"]);
  expect(test.screen.text()).toMatch(/2 working ─+ 4 threads/u);
  expect(test.screen.row(0)).toMatch(/Threads {3}\S.*, \S/u);
  // Closed, it still says how many, and stays closed.
  await test.play("n<up><enter>");
  expect(titles()).toEqual(["Thread 0", "Thread 2", "Working 2"]);
});

it("says so when no agent works", () => {
  expect(listOf(["ready", "input"]).titles().at(-1)).toBe("Working 0");
});

it("the mark goes along when its thread begins to work, and rows wait while somebody moves", async () => {
  const { test, become, titles, marked } = listOf(["ready", "ready", "ready"]);
  await test.pass(5_000);
  await test.play("<home><down>");
  await become(1, "working");
  expect(titles()).toEqual(["Thread 0", "Thread 1", "Thread 2", "Working 0"]);
  await test.pass(HOLD_MS);
  expect(titles()).toEqual(["Thread 0", "Thread 2", "Working 1", "Thread 1"]);
  expect(marked()).toContain("Thread 1");
  await become(1, "input");
  expect(titles().slice(0, 3)).toEqual(["Thread 0", "Thread 1", "Thread 2"]);
  expect(marked()).toContain("Thread 1");
});

it("n goes to the working ones when they are out of sight, and p back", async () => {
  const { test, marked } = listOf([...Array<"ready">(30).fill("ready"), "working"], [80, 24]);
  expect(test.screen.text()).toContain("1 working n");
  await test.play("n");
  expect(marked()).toContain("Thread 30");
  expect(test.screen.text()).not.toContain("1 working n");
  await test.play("p");
  expect(marked()).toContain("Thread 0");
});

it("shows and finds a thread that waits on this computer, also while its machine is away", async () => {
  const client = createFakeClient();
  const all = client.overview.get();
  const away = all.hosts.find(({ phase }) => phase !== "connected")!;
  const usual = all.threads.find(({ ref }) => ref.environmentId === away.environmentId)!;
  const unsent: ThreadRow = {
    ...usual,
    ref: { ...usual.ref, threadId: "waits" as ThreadRow["ref"]["threadId"] },
    key: `${away.environmentId}:waits`,
    title: "Count the mats",
    status: "ready",
    shelf: "active",
    unsent: true,
  };
  const overview = createSignal({ ...all, threads: [unsent, ...all.threads] });
  const test = createTestApp({ client: { ...client, overview }, size: [80, 24] });
  expect(test.screen.text()).toMatch(/✎ Count the mats +Not sent yet/u);
  await test.play("<ctrl+k>mats");
  expect(test.screen.text()).toMatch(/▎✎ Count the mats/u);
});

it("says so when the machine refused the first message of a thread", async () => {
  const client = createFakeClient();
  const all = client.overview.get();
  const refused: ThreadRow = {
    ...all.threads[0]!,
    ref: { ...all.threads[0]!.ref, threadId: "refused" as ThreadRow["ref"]["threadId"] },
    key: `${all.threads[0]!.ref.environmentId}:refused`,
    title: "Count the mats",
    status: "failed",
    shelf: "active",
    unsent: true,
  };
  const overview = createSignal({ ...all, threads: [refused, ...all.threads] });
  const test = createTestApp({ client: { ...client, overview }, size: [80, 24] });
  expect(test.screen.text()).toMatch(/✗ Count the mats +Not sent +/u);
  expect(test.screen.text()).not.toContain("Not sent yet");
});

it("Enter in the filter opens the first thread, also when the working ones are all it finds", async () => {
  const client = createFakeClient();
  client.fake.reconnect(client.overview.get().hosts[1]!.environmentId);
  const test = createTestApp({ client, size: [80, 24] });
  await test.play("/", "watch the");
  expect(test.screen.text()).toMatch(/Working 1\n▎.*Watch the restore run/u);
  await test.play("<enter>");
  expect(test.app.target()?.title).toBe("Watch the restore run");
  expect(test.app.page().places()).toContain("write");
});
