import { expect, it } from "@effect/vitest";
import { splitPatch } from "./patch.ts";

it("names and counts files whatever their names and lines look like", () => {
  const files = splitPatch(
    [
      'diff --git "a/Gr\\303\\266\\303\\237e.md" "b/Gr\\303\\266\\303\\237e.md"',
      '--- "a/Gr\\303\\266\\303\\237e.md"',
      '+++ "b/Gr\\303\\266\\303\\237e.md"',
      "@@ -1,2 +1,2 @@",
      // Lines of the file that look like headers once they carry their sign.
      "--- old rule",
      "+++ new rule",
      " diff --git a/x b/x",
      'diff --git "a/B\\303\\274hne.png" "b/B\\303\\274hne.png"',
      "Binary files differ",
      "diff --git a/old name.ts b/new name.ts",
      "similarity index 100%",
      "rename from old name.ts",
      "rename to new name.ts",
      "",
    ].join("\n"),
  );
  expect(files.map(({ text: _text, ...file }) => file)).toEqual([
    { path: "Größe.md", previousPath: null, change: "changed", additions: 1, deletions: 1 },
    { path: "Bühne.png", previousPath: null, change: "changed", additions: 0, deletions: 0 },
    {
      path: "new name.ts",
      previousPath: "old name.ts",
      change: "renamed",
      additions: 0,
      deletions: 0,
    },
  ]);
});
