import { describe, expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import type { ThreadRow } from "../../client/types.ts";
import { InputParser } from "../../term/parser.ts";
import type { TerminalEvent } from "../../term/types.ts";
import {
  dangerLast,
  followPick,
  PICK_START,
  type SheetRow,
  stepPick,
} from "../../ui/blocks/sheet.ts";
import { key } from "../../ui/testing.ts";
import { createTestApp, type TestApp } from "../testing.ts";

/** Where the keys are: a sheet stands below the row it is about. */
const barOf = (test: TestApp) =>
  test.screen
    .text()
    .split("\n")
    .findLast((line) => line.startsWith("▎"))!;
const row = (key: string, more: Partial<SheetRow> = {}): SheetRow => ({ key, title: key, ...more });

it("the bar stands on what is chosen until somebody moves it", () => {
  const rows = [row("a"), row("b", { on: true }), row("c")];
  expect(followPick(PICK_START, rows)).toMatchObject({ mark: 1, key: "b" });
  // Another one is chosen while it is open.
  const other = [row("a"), row("b"), row("c", { on: true })];
  expect(followPick(followPick(PICK_START, rows), other).key).toBe("c");
  // Words mean the best of what fits, and a bar that was moved stays.
  expect(followPick(PICK_START, rows, true).key).toBe("a");
  const moved = stepPick(followPick(PICK_START, rows), rows, 1);
  expect(followPick(moved, rows).key).toBe("c");
  // The row that was moved to went away: nobody chose its neighbour.
  expect(followPick(moved, rows.slice(0, 2)).key).toBe("b");
});

it("the bar follows its row, and goes to the nearest one that does no harm when that is gone", () => {
  const remove = row("remove", { danger: true });
  const rows = dangerLast([row("a"), remove, row("b"), row("c")]);
  expect(rows.map(({ key }) => key)).toEqual(["a", "b", "c", "gap", "remove"]);
  const at = stepPick(followPick(PICK_START, rows), rows, 2);
  expect(at.key).toBe("c");
  // Rows go and come above it.
  expect(followPick(at, dangerLast([row("c"), remove]))).toMatchObject({ mark: 0, key: "c" });
  expect(followPick(at, dangerLast([row("x"), ...rows]))).toMatchObject({ key: "c" });
  expect(followPick(at, dangerLast([row("a"), row("b"), remove]))).toMatchObject({ key: "b" });
  // Back on it when it comes again, unless somebody moved the bar meanwhile.
  const without = dangerLast([row("a"), row("b"), remove]);
  expect(followPick(followPick(at, without), rows)).toMatchObject({ key: "c" });
  expect(followPick(stepPick(followPick(at, without), without, -1), rows)).toMatchObject({
    key: "a",
  });
  expect(followPick(at, [remove]).mark).toBe(null);
  expect(followPick(at, [row("go", { acts: true }), row("off", { disabled: "why" })]).mark).toBe(
    null,
  );
  // The arrows still reach it, over the empty row.
  expect(stepPick(at, rows, 1).key).toBe("remove");
  expect(stepPick(stepPick(at, rows, 1), rows, -1).key).toBe("c");
});

it("a machine is not removed by Down and Enter, whatever its form does meanwhile", async () => {
  const test = createTestApp({ size: [100, 40] });
  const machines = () => test.client.overview.get().hosts.length;
  const before = machines();
  const marked = () => test.screen.text().split("\n")[test.screen.find("▎")!.y]!;
  await test.play("<ctrl+k>environments<enter><enter>");
  for (let at = 0; at < 30 && !marked().includes("Used here"); at += 1) await test.play("<down>");
  await test.play("<enter>");
  // Most rows of the form are gone, and the bar is where it was.
  expect(marked()).toMatch(/Used here +no/u);
  await test.play("<down>");
  expect(marked()).toContain("Remove it from this terminal");
  await test.play("<enter>", "<enter>");
  expect(test.screen.text()).toContain("from this terminal?");
  await test.play("<down><enter>");
  expect(machines()).toBe(before);
});

it("Enter and letters rest when the row under the bar went away by itself", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client });
  await test.play("<end><up><up>");
  const row = test.app.target()!;
  await client.archiveThread(row.ref);
  await test.pass(0);
  expect(test.app.target()).not.toBe(null);
  expect(test.app.target()!.key).not.toBe(row.key);
  const all = client.overview.get().threads.length;
  await test.play("<enter>");
  expect(test.app.page().key).toBe("threads");
  // `s` would settle it, and what follows may be the rest of a word.
  await test.play("sm<enter>");
  expect(test.app.isFree()).toBe(true);
  expect(client.overview.get().threads).toHaveLength(all);
  await test.pass(500);
  await test.play("<enter>");
  expect(test.app.page().key).not.toBe("threads");
});

it("names the drafts that go with a machine, and offers to keep them", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client, size: [100, 40] });
  const host = client.overview.get().hosts[0]!;
  const row = client.overview
    .get()
    .threads.find(({ ref }) => ref.environmentId === host.environmentId)!;
  const handle = client.open(row.ref);
  handle.draft.set("not sent yet");
  handle.close();
  await test.play("<ctrl+k>environments<enter>x");
  expect(test.screen.text()).toContain("Remove it and delete");
  expect(test.screen.text()).toContain(`“${row.title.slice(0, 7)}`);
  await test.play("u");
  expect(client.overview.get().hosts).toContainEqual(
    expect.objectContaining({ label: host.label }),
  );
});

it("a form closes when what it is about was removed in another window", async () => {
  const test = createTestApp();
  let isThere = true;
  let closed = 0;
  test.app.open({
    kind: "form",
    title: "What is gone",
    rows: () => (isThere ? [{ ...row("name"), run: () => {} }] : []),
    closed: () => {
      closed += 1;
    },
  });
  await test.pass(0);
  expect(test.app.isFree()).toBe(false);
  isThere = false;
  test.app.redraw("data");
  await test.pass(0);
  await test.pass(0);
  expect(test.app.isFree()).toBe(true);
  expect(test.screen.text()).not.toContain("What is gone");
  expect(closed).toBe(1);
});

it("an open thread goes with its machine, and every key still works", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client, size: [120, 40] });
  await test.play("<enter>");
  await client.forget(client.overview.get().threads[0]!.ref.environmentId);
  await test.pass(0);
  expect(test.app.page().key).toBe("threads");
  for (const key of ["<ctrl+r>", "<ctrl+o>", "<escape>", "<escape>", "m"]) await test.play(key);
  expect(test.hasQuit()).toBe(false);
});

it("an action that throws says so instead of ending the program", async () => {
  const test = createTestApp();
  expect(await test.app.act(() => Promise.reject(new Error("no such row")))).toBe(false);
  await test.pass(0);
  expect(test.screen.text()).toContain("a mistake in this client");
});

it("the filter works at once, also when other rows just came", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client });
  await test.play("<end><up><up>");
  await client.archiveThread(test.app.target()!.ref);
  await test.pass(0);
  await test.play("fscore");
  expect(test.screen.text()).toContain("❯ score");
});

describe("the words of a pick decide what Enter takes", () => {
  /** Searches answer when they are told to, as over a slow line. */
  const slow = () => {
    const client = createFakeClient();
    const { search } = client;
    const waiting: Array<() => void> = [];
    client.search = (...given) => {
      const found = search(...given);
      return { ...found, set: (...words) => void waiting.push(() => found.set(...words)) };
    };
    const test = createTestApp({ client });
    const now = () => waiting.splice(0).forEach((each) => each());
    const answer = async () => {
      now();
      await test.pass(0);
    };
    const marked = () => barOf(test);
    return { test, now, answer, marked };
  };
  const paste = (text: string) => ({ type: "paste", text }) as const;

  it("marks the best thread when it comes after the commands", async () => {
    const { test, answer, marked } = slow();
    await test.play("<ctrl+k>");
    await test.send(paste("watch"));
    await answer();
    expect(marked()).toContain("Watch the restore run");
    await test.play("<enter>");
    expect(test.app.page().title().text).toBe("Watch the restore run");
  });

  it("Enter waits for the rows of this text, also with all keys in one go", async () => {
    const { test, answer } = slow();
    const before = test.app.overview().threads.map(({ shelf }) => shelf);
    await test.play("<ctrl+k>");
    for (const letter of "watch") test.screen.type(letter);
    test.screen.send(key("enter"));
    await test.pass(0);
    expect(test.app.isFree()).toBe(false);
    await answer();
    expect(test.app.page().title().text).toBe("Watch the restore run");
    expect(test.app.overview().threads.map(({ shelf }) => shelf)).toEqual(before);
  });

  it("Enter is never lost when the rows for the words came since the last frame", async () => {
    const { test, now } = slow();
    await test.play("<ctrl+k>", "watch");
    now();
    test.screen.send(key("enter"));
    await test.pass(0);
    expect(test.app.page().title().text).toBe("Watch the restore run");
  });

  it("Enter takes the row that was seen when a better one came since the last frame", async () => {
    const client = createFakeClient();
    const { search } = client;
    const [seen, better] = client.overview.get().threads;
    const hit = (row: ThreadRow) => ({
      row,
      place: "title" as const,
      snippet: null,
      messageId: null,
    });
    const state = createSignal({ ...search(null).get(), query: "xyz", hits: [hit(seen!)] });
    client.search = (...given) => ({ ...search(...given), ...state, set: () => {} });
    const test = createTestApp({ client });
    await test.play("<ctrl+k>", "xyz");
    state.set({ ...state.get(), hits: [hit(better!), hit(seen!)] });
    test.screen.send(key("enter"));
    await test.pass(0);
    expect(test.app.page().title().text).toBe(seen!.title);
  });

  const BYTES = "\u000bwatch\rprobe 1";
  const splits = Array.from({ length: BYTES.length }, (_, at) => at);
  it.each([
    ["at once", async (now: () => void) => now()],
    ["after the next piece", async () => {}],
  ] as const)(
    "what follows Enter is for the thread, in one write and split anywhere, answered %s",
    async (_, between) => {
      for (const at of splits) {
        const { test, now, answer } = slow();
        const events: Array<TerminalEvent> = [];
        const parser = new InputParser((token) => events.push(token as TerminalEvent));
        const write = (bytes: string) => {
          parser.feed(Buffer.from(bytes));
          test.screen.send(...events.splice(0));
        };
        if (at > 0) write(BYTES.slice(0, at));
        if (at > 0) await test.pass(0);
        await between(now);
        write(BYTES.slice(at));
        await test.pass(0);
        await answer();
        await answer();
        expect([at, test.app.page().title().text]).toEqual([at, "Watch the restore run"]);
        const ref = test.app.page().thread!()!;
        expect([at, test.client.open(ref).draft.get()]).toEqual([at, "probe 1"]);
      }
    },
  );

  it("Esc takes a waiting Enter back, and so does what is typed when the rows take long", async () => {
    const { test, answer } = slow();
    await test.play("<ctrl+k>watch<enter>", "x", "<escape>");
    await answer();
    expect(test.app.page().key).toBe("threads");
    await test.play("<ctrl+k>watch<enter>");
    await test.pass(1_100);
    await test.play("x");
    await answer();
    expect(test.screen.text()).toContain("❯ watchx");
  });

  it("another key takes the waiting Enter back, and rows for older words are never taken", async () => {
    const { test, answer } = slow();
    await test.play("<ctrl+k>member");
    await answer();
    await test.play("<ctrl+u>watch<enter>");
    await test.pass(1_100);
    await test.play("x");
    await answer();
    expect(test.app.isFree()).toBe(false);
    expect(test.app.page().key).toBe("threads");
  });

  it("stays on the row somebody moved to when more arrives", async () => {
    const { test, answer, marked } = slow();
    await test.play("<ctrl+k>thread<down>");
    const row = marked();
    await answer();
    expect(marked()).toBe(row);
  });
});

it("words in a filter and Enter open the first row, also when all of it arrives in one piece", async () => {
  const test = createTestApp();
  const batch = async (words: string) => {
    test.screen.send(key("f"));
    for (const letter of words) test.screen.type(letter);
    test.screen.send(key("enter"));
    await test.pass(0);
    await test.pass(0);
  };
  await batch("member");
  expect(test.app.page().title().text).toContain("Move member list");
  await test.play("<escape><escape>", "<ctrl+k>archived threads<enter>", "<escape>");
  await test.play("<ctrl+k>projects<enter>");
  await batch("site");
  // Its threads: the list is narrowed to it.
  expect(test.app.page().key).toBe("threads");
  expect(test.screen.text()).toContain("Filter judo-club-site");
});

it("a page that is open is found by its name and says so, before any setting", async () => {
  const test = createTestApp({ size: [100, 30] });
  for (const name of ["Projects", "Storage", "Archived threads", "Settings"]) {
    await test.play(`<ctrl+k>${name.toLowerCase()}<enter>`);
    const open = test.app.page().key;
    await test.play(`<ctrl+k>${name.toLowerCase()}`);
    expect(barOf(test)).toContain(name);
    await test.play("<enter>");
    expect(test.screen.row(29)).toContain("This page is open already.");
    expect(test.app.page().key).toBe(open);
    await test.play("<escape><escape>");
  }
});
