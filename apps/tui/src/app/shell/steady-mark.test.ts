import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import {
  dangerLast,
  followPick,
  PICK_START,
  type SheetRow,
  stepPick,
} from "../../ui/blocks/sheet.ts";
import { createTestApp } from "../testing.ts";

const row = (key: string, more: Partial<SheetRow> = {}): SheetRow => ({ key, title: key, ...more });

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
