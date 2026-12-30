import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import type { ThreadRow } from "../../client/types.ts";
import type { Settings } from "../settings.ts";
import { createTestApp } from "../testing.ts";
import { HOLD_MS } from "./working.ts";

/** Two machines that are there, with threads made to measure. */
const listOf = (
  statuses: ReadonlyArray<ThreadRow["status"]>,
  size: [number, number] = [80, 30],
  /** More about the thread at this place. */
  more: (index: number) => Partial<ThreadRow> = () => ({}),
  settings: Partial<Settings> = {},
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
    ...more(index),
  });
  let now = [...statuses];
  const overview = createSignal({ ...all, hosts, threads: now.map(row) });
  const test = createTestApp({ client: { ...client, overview }, size, settings });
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

const VEREIN = { id: "verein", name: "Verein" } as NonNullable<ThreadRow["group"]>;
/** 0 and 1 are pinned, 2 and 3 a group. */
const places = (index: number): Partial<ThreadRow> => ({
  pinned: index < 2,
  group: index === 2 || index === 3 ? VEREIN : null,
});
const parts = (text: string) =>
  text
    .split("\n")
    .flatMap((line) => /^[ ▎]\s*[▾▸].*$/u.exec(line)?.[0].replace("▎", " ").trim() ?? [])
    .filter((line) => !line.startsWith("▸ Settled"));

it("every part has a heading that says how many are in it and how many work, and the sum is in the rule", async () => {
  const { test, titles } = listOf(
    ["working", "ready", "working", "ready", "input", "failed", "working", "working"],
    [80, 30],
    places,
  );
  expect(parts(test.screen.text())).toEqual([
    "▾ Pinned 2, 1 working",
    "▾ Active 4, 1 working",
    "▾ Verein  2 threads, 1 working",
    "▾ Working 2",
  ]);
  expect(test.screen.text()).toContain("4 working");
  // The bar begins at a thread and not at a heading, and Home goes there again.
  expect(test.app.target()).not.toBeNull();
  await test.play("<home><home>");
  expect(test.app.target()?.title).toBe("Thread 0");
  // Closed, a part names first who waits.
  await test.play("<down><down><enter>");
  expect(titles()).toEqual(["Thread 0", "Thread 1", "Working 2", "Thread 7", "Thread 6"]);
  expect(parts(test.screen.text())[1]).toBe("▸ Active 4, 1 needs you, 1 working");
  // Whoever goes to a thread in it comes back to its part.
  await test.play("<ctrl+g><escape><escape>");
  await test.pass(1);
  expect(test.screen.text()).toMatch(/▎▸ Active/u);
});

it("comes back to the thread one was in, however it was opened", async () => {
  const test = createTestApp({ size: [80, 24], fromTop: false });
  await test.pass(0);
  expect(test.app.target()?.title).toContain("Größere Anzeige");
  await test.play("<ctrl+k>golden<enter>", "<escape><escape>");
  expect(test.app.page().key).toBe("threads");
  expect(test.app.target()?.title).toContain("Golden");
});

it("a closed part says what is new when nobody waits", async () => {
  const { test } = listOf(["ready", "failed", "failed"], [80, 30], () => ({ pinned: false }));
  await test.play("<home><up><enter>");
  expect(parts(test.screen.text())).toEqual(["▸ Active 3, 2 failed"]);
  expect(test.screen.text()).toContain("Working 0");
});

it("n and p go from part to part, and are in the hints from three on", async () => {
  const { test } = listOf(["ready", "ready", "ready", "ready", "working"], [120, 30], places);
  expect(test.screen.row(29)).toContain("n p part");
  await test.play("<home>n");
  expect(test.app.target()?.title).toBe("Thread 2");
  await test.play("n");
  expect(test.app.target()?.title).toBe("Thread 4");
  await test.play("pp");
  expect(test.app.target()?.title).toBe("Thread 0");
  expect(listOf(["ready", "working"], [120, 30]).test.screen.row(29)).not.toContain("n p part");
});

it("without parts there are no headings, and in plain mode they are spoken in full", () => {
  const all: ReadonlyArray<ThreadRow["status"]> = ["working", "ready", "working", "ready"];
  const none = listOf(all, [80, 30], places, { listParts: "none" }).test.screen.text();
  expect(parts(none)).toEqual(["▾ Verein  2 threads, 1 working"]);
  const plain = listOf(all, [100, 30], places, { plain: true }).test.screen.text();
  expect(plain).toContain("Pinned, 2 threads, 1 working, open");
  expect(plain).toContain("Group Verein, 2 threads, 1 working, open");
});

it("in plain mode a number that only changes is not spoken again, but who needs somebody is", async () => {
  const { test, become } = listOf(["ready", "ready", "working", "working"], [100, 30], undefined, {
    plain: true,
  });
  await test.pass(5_000);
  await test.play("<end>");
  const spoken = async (index: number, status: ThreadRow["status"]) => {
    const { length } = test.screen.frames;
    await become(index, status);
    await test.pass(2_000);
    return test.screen.frames.slice(length).join("");
  };
  expect(await spoken(2, "ready")).not.toMatch(/\d threads|\d working/u);
  expect(await spoken(0, "approval")).toContain("needs you");
});

it("n shows the part it goes to, not only its first row at the lower edge", async () => {
  const { test, titles } = listOf(
    [
      ...Array.from({ length: 30 }, () => "ready" as const),
      ...Array.from({ length: 13 }, () => "working" as const),
    ],
    [80, 24],
  );
  expect(titles()).not.toContain("Working 13");
  await test.play("n");
  const shown = titles();
  expect(shown.slice(shown.indexOf("Working 13"))).toHaveLength(14);
  // The same when it is opened at the lower edge.
  await test.play("<up><enter>", "<enter>");
  expect(titles().slice(titles().indexOf("Working 13"))).toHaveLength(14);
});
