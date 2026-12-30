import { expect, it } from "vite-plus/test";
import type { DiagnosticsProcess } from "../../client/areas/diagnostics/types.ts";
import { createTestApp, type TestApp } from "../testing.ts";
import { inKnownOrder } from "./diagnostics.ts";

const machineOf = (test: TestApp) =>
  test.app.overview().hosts.find(({ phase }) => phase === "connected")!.environmentId;

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const)("the pages at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  for (const name of ["diagnostics", "storage"]) {
    await test.play(`<ctrl+k>${name}<enter>`);
    await expect(test.screen.snapshot()).toMatchFileSnapshot(
      `screens/${name}-${columns}x${rows}.txt`,
    );
  }
});

it("opens a failure, copies the report and stops a program only after an answer", async () => {
  const test = createTestApp({ size: [120, 50] });
  const processes = () => test.client.diagnostics(machineOf(test)).get().processes.length;
  await test.play("<ctrl+k>diagnostics<enter>", "n", "<up><up>");
  await test.play("g", "<down><down><enter>");
  expect(test.screen.text()).toContain("The remote does not answer.");
  await test.play("c");
  expect(test.screen.text()).toContain("Report copied.");
  await test.play("G", "x", "<enter>");
  expect(processes()).toBe(4);
  await test.play("1");
  expect(processes()).toBe(3);
  expect(test.screen.text()).toContain("codex was asked to end.");
});

it("says that the machine is away and agents stop before the database gets smaller", async () => {
  const test = createTestApp({ size: [80, 50] });
  const database = () => test.client.storage(machineOf(test)).get().database!;
  await test.play("<ctrl+k>storage<enter>", "m", "database smaller<enter>");
  const asked = test.screen.text().replace(/\s+/gu, " ");
  expect(asked).toContain("away for about 4 minutes");
  expect(asked).toContain("agents that work are stopped");
  await test.play("n");
  expect(database().reclaimable).toBeGreaterThan(0);
  await test.play("m", "database smaller<enter>", "y");
  expect(database().reclaimable).toBe(0);
  await test.play("m", "clean up now<enter>", "y");
  expect(test.screen.text()).toContain("1 thing removed");
});

it("keeps the programs where they were while their numbers change", () => {
  const program = (pid: number) => ({ pid, startedAt: 1 }) as DiagnosticsProcess;
  const keys = (known: ReadonlyArray<string>, now: ReadonlyArray<number>) =>
    inKnownOrder(known, now.map(program)).map(({ pid }) => pid);
  expect(keys([], [1, 2, 3])).toEqual([1, 2, 3]);
  expect(keys(["1:1", "2:1", "3:1"], [3, 4, 1])).toEqual([1, 3, 4]);
});
