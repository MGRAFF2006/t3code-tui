import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";

const marked = (test: ReturnType<typeof createTestApp>) =>
  test.screen.text().split("\n")[test.screen.find("▎")!.y]!;
const hints = (test: ReturnType<typeof createTestApp>) =>
  test.screen.row(test.screen.terminal.rows - 1);
const to = async (test: ReturnType<typeof createTestApp>, name: string) => {
  if (test.app.page().key !== "keys") await test.play("<ctrl+k>change keys<enter>");
  await test.play("<home>");
  for (let at = 0; at < 200 && !marked(test).includes(name); at += 1) await test.play("<down>");
  if (!marked(test).includes(name)) throw new Error(test.screen.text());
};

it("gives an action another key, says it everywhere, and gives the usual one back", async () => {
  const test = createTestApp({ size: [110, 40] });
  await to(test, "Settle thread");
  await test.play("<enter>y");
  expect(marked(test)).toMatch(/yours +y/u);
  await test.play("<escape><home>");
  expect(hints(test)).toContain("y settle");
  const row = test.app.target()!;
  await test.play("s");
  expect(test.app.rowOf(row.ref)?.shelf).toBe("active");
  await to(test, "Settle thread");
  await test.play("x");
  expect(test.settings().keys).toEqual({});
  await test.play("<ctrl+z>");
  expect(test.settings().keys).toEqual({ "thread.settle": "y" });
});

it("refuses with the reason what a terminal cannot tell apart or what always works", async () => {
  const test = createTestApp({ size: [110, 40] });
  await to(test, "New thread ");
  await test.play("<enter>x");
  expect(hints(test)).toContain("where letters are text");
  await test.play("<ctrl+a>");
  expect(hints(test)).toContain("in the text of the box");
  await test.play("<ctrl+k>");
  expect(hints(test)).toContain("always does the same");
  await test.play("<escape>");
  expect(test.settings().keys).toEqual({});
  await to(test, "All keys");
  await test.play("<enter>");
  expect(hints(test)).toContain("a way back");
});

it("names who has the key already, and swaps the two", async () => {
  const test = createTestApp({ size: [110, 40] });
  await to(test, "Settle thread");
  await test.play("<enter>z");
  expect(test.screen.text()).toContain("already is “Snooze");
  await test.play("<down><enter>");
  expect(test.settings().keys).toEqual({});
  await test.play("<enter>z1");
  expect(test.settings().keys).toEqual({ "thread.settle": "z", "thread.snooze": "s" });
});
