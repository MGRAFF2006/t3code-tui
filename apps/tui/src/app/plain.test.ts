/** Plain mode, as a screen reader gets it: `screen.row` is what the terminal shows. */
import { expect, it } from "vite-plus/test";
import * as asks from "./conversation/scenes-asks.ts";
import { createScene, entry } from "./conversation/scene.ts";
import { shiftOf } from "./plain.ts";
import { sayRow } from "./plain-row.ts";
import { createTestApp, type TestApp } from "./testing.ts";

const PLAIN = { plain: true } as const;
/** The row the cursor stands on, which is what a screen reader reads after a key. */
const underCursor = (test: TestApp) => test.screen.row(test.screen.cursor!.y).trimEnd();

it.each([
  ["▎✗ Nightly backup check       homelab   43m", "Failed: Nightly backup check, homelab, 43m"],
  [" ? Which date   Awaiting Input   site", "Awaiting Input: Which date, site"],
  [" $ Watch it     Running command  5m", "Running command: Watch it, 5m"],
  [" ▸ Snoozed 1   ▸ Settled 61", "Snoozed 1, closed, Settled 61, closed"],
  [" 1 working ──────────── 9 threads", "1 working, 9 threads"],
  [" ● Working 12s   ^C^C stop", "Working 12s, Ctrl+C twice stop"],
  ["────────────────────", ""],
  ["     if (a)  return  1;", "  if (a)  return  1;"],
  [" Enter open   ^K all commands", "Enter open, Ctrl+K all commands"],
])("says %s", (drawn, said) => {
  expect(sayRow([...drawn]).text).toBe(said);
});

it("stands on the marked row, in one column at any width, without rules and symbols", async () => {
  const test = createTestApp({ size: [200, 30], settings: PLAIN });
  await test.play("<down>");
  expect(underCursor(test)).toBe("Active, 8 threads, open");
  await test.play("<down>");
  expect(underCursor(test)).toMatch(/^Pending Approval: Add keyboard control/u);
  expect(test.screen.text()).not.toMatch(/[─│▎●✓✗▸]/u);
  await test.play("<enter>");
  expect(test.screen.row(29)).toMatch(/^(?:Writing|Commands)\. /u);
});

it("does not say times that only counted on", async () => {
  const test = createTestApp({ size: [100, 30], settings: PLAIN });
  const { length } = test.screen.frames;
  await test.pass(5 * 60_000);
  expect(test.screen.frames.slice(length).join("")).not.toMatch(/\d+m\b/u);
});

it("puts a request before the conversation when both are new, and a sheet below what was read", async () => {
  const scene = createScene(
    [entry("message", "20:50", { from: "you", text: "Look at the backup" })],
    {
      thread: { running: true, requests: [asks.approvalRequest()] },
      row: { status: "approval" },
    },
  );
  const test = createTestApp({ client: scene.client, size: [100, 30], settings: PLAIN });
  await test.play(scene.keys);
  await test.pass(1_000);
  const at = (text: string) => test.screen.find(text)!.y;
  expect(test.screen.row(1)).toMatch(/^Pending Approval/u);
  expect(at("Approve")).toBeLessThan(at("Look at the backup"));
  await test.play("<ctrl+k>");
  expect(at("Threads and commands")).toBeGreaterThan(at("Look at the backup"));
  expect(underCursor(test)).toBe("A thread, a word in it, or a command");
});

it("says an answer in whole paragraphs while it is written", async () => {
  const message = (text: string, streaming: boolean) => [
    entry("message", "20:50", { text, streaming }),
  ];
  const scene = createScene(message("First one.\n\nSecond is not", true), {
    thread: { running: true },
  });
  const test = createTestApp({ client: scene.client, size: [100, 30], settings: PLAIN });
  await test.play(scene.keys);
  expect(test.screen.text()).toContain("First one.");
  expect(test.screen.text()).not.toContain("Second");
  scene.change({ running: false }, message("First one.\n\nSecond is not long.", false));
  await test.pass(500);
  expect(test.screen.text()).toContain("Second is not long.");
});

it("knows rows again that only moved", () => {
  expect(shiftOf(["a", "b", "c"], ["b", "c", "d"])).toBe(1);
  expect(shiftOf(["b", "c"], ["a", "b", "c"])).toBe(-1);
  expect(shiftOf(["a, 1m", "b"], ["a, 2m", "b"])).toBe(0);
  expect(shiftOf(["a", "b"], ["x", "y"])).toBe(null);
});

it("leaves the rows of a conversation where they are while it goes on", async () => {
  const said = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      entry("message", "20:50", { text: `Sentence number ${index}.` }),
    );
  const scene = createScene(said(3), { thread: { running: true } });
  const test = createTestApp({ client: scene.client, size: [100, 24], settings: PLAIN });
  await test.play(scene.keys);
  const row = () => test.screen.find("Sentence number 2.")?.y;
  const first = row();
  scene.change({}, said(4));
  await test.pass(500);
  expect(row()).toBe(first);
  // An answer that waits comes below it, and takes nothing of it away.
  scene.change({ requests: [asks.approvalRequest()] });
  await test.pass(500);
  expect(row()).toBe(first);
  expect(test.screen.find("Pending Approval")!.y).toBeGreaterThan(first!);
});

it("waits with what a word finds until it is there, and goes to the row an arrow chooses", async () => {
  const test = createTestApp({ size: [100, 30], settings: PLAIN });
  await test.play("<ctrl+k>");
  const before = test.screen.row(3);
  await test.play("golden");
  expect(underCursor(test)).toBe("golden");
  expect(test.screen.row(3)).toBe(before);
  await test.pass(700);
  expect(test.screen.text()).toContain("Done: Golden score timer");
  expect(underCursor(test)).toBe("golden");
  await test.play("<down>");
  expect(underCursor(test)).not.toBe("golden");
  expect(underCursor(test)).not.toBe("");
  await test.play("<up>");
  expect(underCursor(test)).toContain("Golden score timer");
  await test.play("x");
  expect(underCursor(test)).toBe("goldenx");
});
