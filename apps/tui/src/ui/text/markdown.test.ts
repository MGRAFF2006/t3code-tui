import { describe, expect, it } from "vite-plus/test";

import type { Line } from "../types.ts";
import { createMarkdown, createText, type MarkdownOptions } from "./markdown.ts";
import { spansWidth } from "./wrap.ts";

const FENCE = "```";
const textOf = (line: Line) => line.spans.map((span) => span.text).join("");
const show = (
  source: string,
  width = 40,
  options: MarkdownOptions = { gutter: 0 },
  open = false,
) => {
  const block = createMarkdown("a", options);
  block.update(source, open);
  return block.lines(width + 1).map((line) => textOf(line).trimEnd());
};
/** Style names of the spans that have any. */
const looks = (source: string, open = false) => {
  const block = createMarkdown("a", { gutter: 0 });
  block.update(source, open);
  return block
    .lines(200)
    .flatMap((line) => line.spans)
    .filter((span) => span.style)
    .map((span) => [span.text, Object.keys(span.style!).join(" ")]);
};

const DOCUMENT = `# Why the clock drifts

The drift comes from \`useMatchClock\`. It counts **ticks**, and *Größe* 日本語の文章はどこでも改行できます。

1. Store when the clock started
   - in \`src/clock\`
   - and nowhere else

   A second paragraph.
2. Work out the rest

> [!WARNING]
> Tabs in the background
> send fewer ticks.

| Case | Before | After |
| :--- | ---: | :---: |
| Pause of 5 s | +0.4 s | 0.0 s |
| Golden score, 3 pauses | +0.9 s | **0.0 s** |

${FENCE}ts
const now = pausedAt ?? performance.now(); /* a
comment */ return \`x\`;
${FENCE}

See [the file](https://example.com/a_(b)), https://t3.gg/x. and ~~old~~ text.

- [x] done
- [ ] open

---
End.`;

describe("markdown", () => {
  it("lays out a whole answer", () => {
    expect(show(DOCUMENT)).toMatchInlineSnapshot(`
      [
        "Why the clock drifts",
        "",
        "The drift comes from \`useMatchClock\`. It",
        "counts ticks, and Größe 日本語の文章はど",
        "こでも改行できます。",
        "",
        "1. Store when the clock started",
        "   - in \`src/clock\`",
        "   - and nowhere else",
        "",
        "   A second paragraph.",
        "2. Work out the rest",
        "",
        "│ Warning",
        "│ Tabs in the background send fewer",
        "│ ticks.",
        "",
        "Case                     Before   After",
        "───────────────────────────────────────",
        "Pause of 5 s             +0.4 s   0.0 s",
        "Golden score, 3 pauses   +0.9 s   0.0 s",
        "",
        "  const now = pausedAt ?? performance.no",
        "↪ w(); /* a",
        "  comment */ return \`x\`;",
        "",
        "See the file, https://t3.gg/x. and old",
        "text.",
        "",
        "- [x] done",
        "- [ ] open",
        "",
        "────────────────────────────────────────",
        "",
        "End.",
      ]
    `);
  });

  it("keeps hanging indents and says what copying leaves out", () => {
    const block = createMarkdown("a", { symbol: { text: "❯" }, right: [{ text: "14:02" }] });
    block.update("- one two three four\n\n> quoted words here");
    const lines = block.lines(26);
    expect(lines.map(textOf)).toEqual([
      " ❯ - one two three",
      "     four",
      "",
      "   │ quoted words",
      "   │ here",
    ]);
    expect(lines.map((line) => [line.gutter ?? 0, line.wrapped ?? false])).toEqual([
      [3, false],
      [5, "space"],
      [0, false],
      [5, false],
      [5, "space"],
    ]);
    expect(lines[0]!.right).toEqual([{ text: "14:02" }]);
  });

  it("turns a table that is too wide into a list per row", () => {
    const source =
      "| Case | Before the change | After |\n|---|---|---|\n| A pause | drifts by half a second | fine |";
    expect(show(source, 34)).toMatchInlineSnapshot(`
      [
        "A pause",
        "  Before the   drifts by half a",
        "  change       second",
        "  After        fine",
      ]
    `);
  });

  it("wraps code without losing a space", () => {
    expect(show(`${FENCE}\n\tif (a)    return b;\n${FENCE}`, 14)).toEqual([
      "      if (a)",
      "↪   return b;",
    ]);
  });

  it.each([
    [
      "**bold** and *italic*",
      [
        ["bold", "bold"],
        ["italic", "italic"],
      ],
    ],
    ["***both***", [["both", "bold italic"]]],
    ["snake_case_name and 5 * 3 * 2", []],
    [
      "**„Zitat“**와 **強調。**です",
      [
        ["„Zitat“", "bold"],
        ["強調。", "bold"],
      ],
    ],
    ["`a ** b` \\*no\\*", [["`a ** b`", "ink"]]],
    [
      "[**x** y](https://a.b)",
      [
        ["x", "bold underline link"],
        [" y", "underline link"],
      ],
    ],
    ["[a][ref]\n\n[ref]: https://a.b", [["a", "underline link"]]],
    ["array[0] and [x] and a <Tag> &amp; b", []],
  ])("reads %s", (source, wanted) => {
    expect(looks(source)).toEqual(wanted);
  });

  it("treats what is still open as closed, so nothing jumps", () => {
    expect(show("The **bold te", 40, { gutter: 0 }, true)).toEqual(["The bold te"]);
    expect(looks("The **bold te", true)).toEqual([["bold te", "bold"]]);
    expect(show("Text\n-", 40, { gutter: 0 }, true)).toEqual(["Text"]);
    expect(show("Text\n\n``", 40, { gutter: 0 }, true)).toEqual(["Text"]);
    expect(show("See [the file](https://exa", 40, { gutter: 0 }, true)).toEqual(["See the file"]);
    expect(show("| Case | Bef", 40, { gutter: 0 }, true)[0]).toBe("Case   Bef");
  });

  it("gives the same rows in small steps as at once", () => {
    const whole = createMarkdown("a");
    for (const size of [1, 7, 30]) {
      const block = createMarkdown("b");
      for (let end = size; end < DOCUMENT.length; end += size) {
        block.update(DOCUMENT.slice(0, end), true);
        whole.update("");
        whole.update(DOCUMENT.slice(0, end), true);
        expect(block.lines(50)).toEqual(whole.lines(50));
      }
      block.update(DOCUMENT, false);
      whole.update(DOCUMENT, false);
      expect(block.lines(50)).toEqual(whole.lines(50));
    }
  });

  it("survives lists inside of lists without end", () => {
    expect(show(`${"- ".repeat(5000)}x`, 60).join("")).toContain("x");
  });

  it("never makes a row that is too wide", () => {
    for (let width = 6; width < 70; width++) {
      const block = createMarkdown("a");
      block.update(DOCUMENT);
      for (const line of block.lines(width + 8))
        expect(spansWidth(line.spans)).toBeLessThanOrEqual(width + 7);
    }
  });
});

describe("text", () => {
  it("breaks between Chinese and Japanese characters but not inside of a Latin word", () => {
    const lines = createText("a", "日本語abcdef。日本「語」", { gutter: 0 }).lines(11);
    expect(lines.map(textOf)).toEqual(["日本語", "abcdef。日", "本「語」"]);
  });

  it("keeps line breaks and spaces, and cuts what has no spaces", () => {
    const lines = createText("a", "**no** Markdown\n  two  spaces\n\n0123456789abcdef", {
      gutter: 0,
    }).lines(16);
    expect(lines.map(textOf)).toEqual([
      "**no** Markdown",
      "  two  spaces",
      "",
      "0123456789abcde",
      "f",
    ]);
    expect(lines.at(-1)!.wrapped).toBe(true);
  });
});
