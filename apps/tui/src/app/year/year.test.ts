import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp } from "../testing.ts";
import { yearPieces } from "./parts.ts";

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const)("the page at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  await test.play("<ctrl+k>year summary<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/year-${columns}x${rows}.txt`);
});

it("shows all of it, and leads to the longest thread", async () => {
  const test = createTestApp({ size: [100, 120] });
  await test.play("<ctrl+k>wrapped<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot("screens/whole-100x120.txt");
  await test.play("n".repeat(5), "<down><down><down>", "<enter>");
  expect(test.screen.row(0)).toContain("Golden score");
});

it("says what is missing instead of a summary, and never prints the control characters of a name", () => {
  const { report } = createFakeClient().year().get();
  const words = (state: Partial<Parameters<typeof yearPieces>[0]>) =>
    yearPieces({ loading: false, report, missing: [], unasked: 0, ...state }, () => null)
      .flatMap(({ part }) => part.block.lines(90))
      .flatMap(({ spans, right = [] }) => [...spans, ...right])
      .map((span) => span.text)
      .join("");
  expect(words({ report: { ...report!, prompts: 3 } })).toContain("too little for a summary");
  expect(words({ report: null, missing: [{ machine: "a\u001b[2J", why: "Gone." }] })).toContain(
    "Without a\\u{1b}[2J. Gone.",
  );
  expect(words({ unasked: 2 })).toContain("2 agents wait for your word");
});

it("copies from its menu too, as the hints say", async () => {
  const test = createTestApp({ size: [100, 40] });
  await test.play("<ctrl+k>wrapped<enter>", "m", "copy<enter>");
  await test.pass(100);
  expect(test.screen.copied).toHaveLength(1);
});
