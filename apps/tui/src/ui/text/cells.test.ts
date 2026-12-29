import { describe, expect, it } from "vite-plus/test";

import { clusters, shorten, measure, take } from "./cells.ts";
import { clean } from "./clean.ts";

const parts = (text: string) => clusters(text).map((cluster) => cluster.text);
const point = (...codes: ReadonlyArray<number>) => String.fromCodePoint(...codes);

describe("cells", () => {
  it.each([
    ["plain", 5],
    ["Größe", 5],
    ["日本語", 6],
    ["한국어", 6],
    [`e${point(0x301)}`, 1],
    ["🥋", 2],
    ["👩🏽‍💻", 2],
    ["👨‍👩‍👧‍👦", 2],
    ["🇩🇪🇯🇵", 4],
    [`1${point(0xfe0f, 0x20e3)}`, 2],
    [`❤${point(0xfe0f)}`, 2],
    ["❤", 1],
    [`🏴${point(0xe0067, 0xe0062, 0xe0065, 0xe006e, 0xe0067, 0xe007f)}`, 2],
    ["กำ", 2],
    ["● ✓ ▸ …", 7],
  ])("%s takes %i cells", (text, width) => {
    expect(measure(text)).toBe(width);
    expect(clean(text)).toBe(text);
  });

  it("keeps together what a reader sees as one character", () => {
    expect(parts("👨‍👩‍👧a🇩🇪🇯🇵")).toEqual(["👨‍👩‍👧", "a", "🇩🇪", "🇯🇵"]);
    // Devanagari: the conjunct in the middle is one character (rule GB9c).
    expect(parts("नमस्ते")).toEqual(["न", "म", "स्ते"]);
    expect(parts(point(0x1112, 0x1161, 0x11ab, 0x1100))).toHaveLength(2);
  });

  it("never cuts a character in half", () => {
    expect(take("日本語", 3)).toBe("日");
    expect(shorten("日本語 names", 6)).toBe("日本…");
    expect(shorten("one two", 5)).toBe("one…");
    expect(shorten("fits", 4)).toBe("fits");
    expect(shorten("no", 0)).toBe("");
  });
});

describe("clean", () => {
  it.each([
    ["an escape sequence", `a${point(0x1b)}[31m`, "a␛[31m"],
    ["a delete", `a${point(0x7f)}`, "a␡"],
    ["an eight-bit control", `a${point(0x9b)}31m`, "a�31m"],
    ["a direction override", `x${point(0x202e)}gpj.exe`, "x�gpj.exe"],
    ["a zero-width space", `rm${point(0x200b)} -rf`, "rm· -rf"],
    ["a joiner between Latin letters", `r${point(0x200d)}m`, "r·m"],
    ["hidden text in tags", `ok${point(0xe0068, 0xe0069)}`, "ok��"],
    ["hidden text in variation selectors", `👍${point(0xfe01, 0xfe02)}`, `👍${point(0xfe01)}·`],
    ["half a character", `${point(0xd83d)}x`, "�x"],
    ["a mark without a letter", ` ${point(0x301)}a`, ` ◌${point(0x301)}a`],
    ["tabs and line breaks", "a\tb\r\nc", "a  b c"],
  ])("shows %s", (_name, text, wanted) => {
    expect(clean(text)).toBe(wanted);
    expect(clean(wanted)).toBe(wanted);
  });

  it("leaves a non-joiner where Persian needs it", () => {
    const text = `می${point(0x200c)}خواهم`;
    expect(clean(text)).toBe(text);
  });
});
