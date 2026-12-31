/** Colours in pieces of a file, where what stands above is not there. Wrong ones would hurt more than none. */
import { describe, expect, it } from "vite-plus/test";
import { openAbove } from "./code-above.ts";
import { createDiff } from "./diff.ts";

/** What has a colour in each line, as `ink: text`. */
const colours = (path: string, start: number, lines: string, split = false) => {
  const all = lines.split("\n");
  const count = (sign: string) => all.filter((line) => line[0] === " " || line[0] === sign).length;
  const patch = `@@ -${start},${count("-")} +${start},${count("+")} @@\n${lines}`;
  return createDiff("a", patch, { path, split })
    .rows(200)
    .slice(start > 1 ? 1 : 0)
    .map(({ line }) =>
      line.spans.flatMap(({ text, style }) =>
        ["keyword", "string", "number", "comment"].includes(style?.ink ?? "")
          ? [`${style!.ink}: ${text}`]
          : [],
      ),
    );
};

describe("a hunk", () => {
  it("that begins in a comment has it as one, up to where it ends", () => {
    expect(colours("a.ts", 40, "  * for the new one\n- * if not\n  */\n return 1;")).toEqual([
      ["comment:  * for the new one"],
      ["comment:  * if not"],
      ["comment:  */"],
      ["keyword: return", "number: 1"],
    ]);
    expect(colours("a.ts", 40, "  * for the new one\n+ * with a clock")).toEqual([
      ["comment:  * for the new one"],
      ["comment:  * with a clock"],
    ]);
  });

  it("does not take a pattern, a glob or a sum for the end of a comment", () => {
    for (const line of [' const all = "**/*.ts";', " const r = /.*/", " return a * b;"])
      expect(colours("a.ts", 40, `${line}\n const b = 1;`)[1]).toEqual([
        "keyword: const",
        "number: 1",
      ]);
  });

  it("that begins in a long string has it as one, and is plain when nobody can tell", () => {
    expect(colours("a.ts", 40, " FROM bouts for all\n `;\n const a = 1;")).toEqual([
      ["string: FROM bouts for all"],
      ["string: `"],
      ["keyword: const", "number: 1"],
    ]);
    expect(colours("a.ts", 40, " const q = `select\n for`;\n return q;")).toEqual([
      ["keyword: const", "string: `select"],
      ["string: for`"],
      ["keyword: return"],
    ]);
    expect(colours("a.py", 40, ' for one in all\n """\n return 1')).toEqual([[], [], []]);
    expect(colours("a.py", 40, ' def left():\n     """\n     for the rest\n     """')).toEqual([
      ["keyword: def"],
      ['string:     """'.replace("    ", "")],
      ["string:     for the rest"],
      ['string:     """'],
    ]);
  });

  it("at the beginning of a file has nothing above it", () => {
    expect(colours("a.py", 1, ' """\n for all\n """')).toEqual([
      ['string: """'],
      ["string: for all"],
      ['string: """'],
    ]);
  });
});

it("a comment that only the old side has does not colour the new one", () => {
  const lines = " a();\n-/* once\n+const b = 1;\n if (b) c();\n-*/";
  expect(colours("a.ts", 40, lines)).toEqual([
    [],
    ["comment: /* once"],
    ["keyword: const", "number: 1"],
    ["keyword: if"],
    ["comment: */"],
  ]);
  // Side by side the same line is a comment at the left and code at the right.
  expect(colours("a.ts", 40, lines, true)[2]).toEqual(["comment: if (b) c();", "keyword: if"]);
});

it("the next hunk begins anew", () => {
  const patch = `--- a/x.ts
+++ b/x.ts
@@ -1,1 +1,1 @@
-a
+/* open
@@ -90,1 +90,1 @@
-b
+const c = 1;`;
  const last = createDiff("a", patch).rows(100).at(-1)!;
  expect(last.line.spans.map(({ style }) => style?.ink)).toContain("keyword");
});

it("tells what is open from the first thing that says it", () => {
  const above = (name: string, ...lines: ReadonlyArray<string>) => openAbove(lines, name);
  expect(above("ts", "x", "y */", "z")).toMatchObject({ ink: "comment" });
  expect(above("ts", "/* a */", "b */")).toMatchObject({ ink: "comment" });
  expect(above("ts", "/* a", "b */")).toBe(null);
  expect(above("lua", "a[b[1]]")).toBe(null);
  expect(above("md", "A --> B")).toBe(null);
  expect(above("ts", "text`")).toBe(undefined);
  expect(above("ts", "  text`,", "b")).toMatchObject({ ink: "string", until: "`" });
  expect(above("ts", "const a = sql`", "b")).toBe(null);
  expect(above("nothing", "*/")).toBe(null);
});
