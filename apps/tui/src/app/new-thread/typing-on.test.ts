/** Somebody who types on right after Enter, while the thread is still on its way. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp, type TestApp } from "../testing.ts";

const KEY_MS = 20;
const LATER = "w1 w2 w3 w4 w5 w6 w7 w8 w9";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => void vi.useRealTimers());

const type = async (test: TestApp, text: string) => {
  for (const letter of text) {
    await test.play(letter);
    await vi.advanceTimersByTimeAsync(KEY_MS);
  }
};
const arrive = async (test: TestApp) => {
  await vi.advanceTimersByTimeAsync(5_000);
  await test.pass(0);
};
/** The text in the box, on one line. */
const box = (test: TestApp) => {
  const rows = test.screen.text().split("\n");
  const first = rows.findLastIndex((row) => row.startsWith(" ❯"));
  return rows.slice(first, -1).join("\n").replace(" ❯ ", "").trimEnd();
};
const sent = (test: TestApp) => {
  const ref = test.app.page().thread?.();
  if (!ref) return null;
  const entry = test.client
    .open(ref)
    .get()
    .entries.find(({ kind }) => kind === "message");
  return entry?.kind === "message" ? entry.text : null;
};
const isEmptyNext = async (test: TestApp) => {
  await test.play("<ctrl+n>");
  expect(test.app.page().key).toBe("new-thread");
  expect(box(test)).toMatch(/^Ask anything/u);
};

describe.each([0, 200, 2_000])("a start that takes %i ms", (latency) => {
  it("puts what was typed since into the box of the new thread, in order and complete", async () => {
    const test = createTestApp();
    test.client.fake.latency(latency);
    await test.play("<ctrl+n>third prompt<enter>");
    await type(test, LATER);
    await arrive(test);
    expect(sent(test)).toBe("third prompt");
    expect(box(test)).toBe(LATER);
    await isEmptyNext(test);
  });

  it("keeps it for the next one after Ctrl+S", async () => {
    const test = createTestApp();
    test.client.fake.latency(latency);
    await test.play("<ctrl+n>third prompt<ctrl+s>");
    await type(test, LATER);
    await arrive(test);
    expect(test.app.page().key).toBe("new-thread");
    expect(box(test)).toBe(LATER);
    expect(
      test.app.overview().threads.filter(({ title }) => title === "third prompt"),
    ).toHaveLength(1);
  });

  it("brings everything back when it fails, what was sent first", async () => {
    const test = createTestApp();
    test.client.fake.latency(latency);
    test.client.fake.failNext("startThread", "homelab-dev did not answer.");
    await test.play("<ctrl+n>third prompt<enter>");
    await type(test, LATER);
    await arrive(test);
    expect(test.app.page().key).toBe("new-thread");
    expect(box(test).split(/\n\s*/u)).toEqual(["third prompt", LATER]);
    expect(test.screen.text()).toContain("homelab-dev did not answer.");
  });
});

it("Esc during the start leaves no draft behind, and the thread has what was typed", async () => {
  const test = createTestApp();
  test.client.fake.latency(2_000);
  await test.play("<ctrl+n>third prompt<enter>");
  await type(test, "w1 w2");
  await test.play("<escape>");
  await arrive(test);
  expect(test.app.page().key).toBe("threads");
  const row = test.app.overview().threads.find(({ title }) => title === "third prompt")!;
  expect(test.client.open(row.ref).draft.get()).toBe("w1 w2");
  await isEmptyNext(test);
});

it("Esc during a start that fails brings the text back into the next new thread", async () => {
  const test = createTestApp();
  test.client.fake.latency(2_000);
  test.client.fake.failNext("startThread", "homelab-dev did not answer.");
  await test.play("<ctrl+n>third prompt<enter>");
  await type(test, "w1");
  await test.play("<escape><ctrl+n>");
  expect(box(test)).toMatch(/^Ask anything/u);
  await type(test, "own");
  await arrive(test);
  expect(box(test).split(/\n\s*/u)).toEqual(["third prompt", "w1", "own"]);
});

it.each([
  { when: "before the message is stored", isStored: false, text: ["third prompt", "w1 w2"] },
  { when: "after that", isStored: true, text: ["w1 w2"] },
])(
  "quitting during the start loses nothing and sends nothing twice, $when",
  async ({ isStored, text }) => {
    const client = createFakeClient();
    const first = createTestApp({ client });
    client.fake.latency(60_000);
    await first.play("<ctrl+n>third prompt<enter>");
    await type(first, "w1 w2");
    first.app.stop();
    const [project] = client.overview.get().projects;
    if (isStored) client.newDraft(project!.environmentId, project!.id).set("");
    client.fake.latency(0);
    // Another run knows nothing but what is on the disk.
    const next = createTestApp({ client: { ...client }, file: first.file });
    await next.play("<ctrl+n>");
    expect(box(next).split(/\n\s*/u)).toEqual(text);
  },
);

describe("commands of the project that have to be read first", () => {
  const ASKS = "wants to run commands";
  const begun = async () => {
    const test = createTestApp({ folder: "/home/mathis/Projects/judo-club-site" });
    await test.play("<ctrl+n>", "<ctrl+o>new worktree from<enter>");
    test.client.fake.latency(200);
    await test.play("third prompt<enter>");
    return test;
  };
  it("are shown to whoever waits", async () => {
    const test = await begun();
    await arrive(test);
    expect(test.screen.text()).toContain(ASKS);
  });
  it("are not approved by a letter of the next message", async () => {
    const test = await begun();
    await type(test, "maybe yes");
    await arrive(test);
    expect(test.app.isFree()).toBe(true);
    expect(box(test).split(/\n\s*/u).slice(0, 2)).toEqual(["third prompt", "maybe yes"]);
    expect(test.screen.text()).toContain("Try it again to read them");
    expect(test.app.overview().threads.some(({ title }) => title === "third prompt")).toBe(false);
  });
});
