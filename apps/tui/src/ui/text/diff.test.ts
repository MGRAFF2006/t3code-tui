import { describe, expect, it } from "vite-plus/test";

import { createTestScreen } from "../testing.ts";
import { createText } from "./markdown.ts";
import { createDiff, fileLine, parsePatch, underDiff } from "./diff.ts";

const PATCH = `diff --git a/src/clock.ts b/src/clock.ts
--- a/src/clock.ts
+++ b/src/clock.ts
@@ -18,6 +18,7 @@ export function useMatchClock(limit: number)
   const [pausedAt, setPausedAt] = useState<number | null>(null);
   const [startedAt, setStartedAt] = useState(() => performance.now());
-  const [ticks, setTicks] = useState(0);
-  const left = limit - ticks * TICK_MS;
+  const now = pausedAt ?? performance.now();
+  // Ticks stop in background tabs. The start time does not. 給水タイム, the break does not count at all.
+	const left = Math.max(0, limit - (now - startedAt));
 
   const matte = useCallback(() => setPausedAt(performance.now()), []);
@@ -30 +31,2 @@
--- not a header
+a
+b
\\ No newline at end of file
`;

const screenOf = (columns: number, rows: number) => {
  const file = { path: "src/clock.ts", additions: 5, deletions: 3, open: true };
  const diff = createDiff("a", PATCH);
  const screen = createTestScreen({ columns, rows });
  screen.renderer.setView((surface) => {
    const note = createText("n", "Bitte unterscheiden.", { gutter: 0 });
    const lines = [fileLine(file, columns)];
    diff.rows(columns).forEach((row, i, all) => {
      lines.push(row.line);
      if (row.item === 5 && all[i + 1]?.item !== 5)
        lines.push(...underDiff(note.lines(columns - 8)));
    });
    lines.forEach((line, y) => surface.line(y, line));
  });
  return screen;
};

describe("diff", () => {
  it.each([
    [60, 22],
    [80, 20],
    [170, 16],
  ])("draws %i columns", async (columns, rows) => {
    await expect(screenOf(columns, rows).snapshot()).toMatchFileSnapshot(
      `./screens/diff-${columns}x${rows}.txt`,
    );
  });

  it("numbers lines on both sides and trusts the counts, not the signs", () => {
    const items = parsePatch(PATCH);
    expect(items.at(-4)).toEqual({
      kind: "removed",
      text: "-- not a header",
      before: 30,
      after: null,
    });
    expect(items.at(-2)).toEqual({ kind: "added", text: "b", before: null, after: 32 });
    expect(items.at(-1)!.kind).toBe("note");
    expect(
      parsePatch("@@ -1,9 +1,9 @@\n a\n@@ -20,1 +20,1 @@ f\n b").map((item) => item.kind),
    ).toEqual(["same", "hunk", "same"]);
    expect(parsePatch("Binary files a/x.png and b/x.png differ")[0]!.text).toBe("Not a text file");
  });

  it("keeps the name of a file when its path is too long", () => {
    const file = {
      path: "src/a/very/long/folder/useMatchClock.ts",
      additions: 1,
      deletions: 0,
      open: false,
    };
    expect(fileLine(file, 40).spans[3]!.text).toBe("…/folder/useMatchClock.ts");
  });
});
