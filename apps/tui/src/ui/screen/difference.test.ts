import { describe, expect, it } from "vite-plus/test";

import { createEncoder } from "../../term/encoder.ts";
import type { Capabilities } from "../../term/types.ts";
import { TEST_CAPABILITIES } from "../testing.ts";
import { createTheme } from "../theme.ts";
import type { Ink, Paper, Style } from "../types.ts";
import { createLook, difference } from "./difference.ts";
import { glyphText, Grid, REST } from "./grid.ts";
import { createFrame, GridSurface } from "./surface.ts";
import { VirtualTerminal } from "./virtual-terminal.ts";

/** Repeatable random numbers. */
function randomFrom(seed: number) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    return ((state ^ (state >>> 13)) >>> 0) / 2 ** 32;
  };
  const below = (end: number) => Math.floor(next() * end);
  return { below, pick: <A>(all: ReadonlyArray<A>): A => all[below(all.length)]! };
}

const WORDS = [
  "a",
  " ",
  "   ",
  "word",
  "Größe",
  "日本",
  "🥋",
  "👨‍👩‍👧",
  "🇩🇪",
  "❤️",
  "é",
  "─────",
  "✅",
  "………",
];
const INKS: ReadonlyArray<Ink> = ["text", "quiet", "accent", "failed"];
const PAPERS: ReadonlyArray<Paper> = ["marked", "added"];

function scribble(grid: Grid, random: ReturnType<typeof randomFrom>): void {
  const screen = GridSurface.whole(createFrame(grid));
  const style = (): Style => ({
    ink: random.pick(INKS),
    ...(random.below(3) === 0 && { bold: true }),
    ...(random.below(4) === 0 && { paper: random.pick(PAPERS) }),
    ...(random.below(6) === 0 && {
      exact: { fg: random.pick([null, 1, [9, 8, 7]] as const), bg: null },
    }),
    ...(random.below(9) === 0 && { link: random.pick(["https://t3.gg", "https://a.example"]) }),
  });
  if (random.below(6) === 0) grid.clear();
  for (let i = random.below(8); i >= 0; i--) {
    const x = random.below(grid.width + 6) - 3;
    const y = random.below(grid.height);
    const rect = { x, y, width: 1 + random.below(grid.width), height: 1 + random.below(3) };
    if (random.below(3) === 0) screen.paint(rect, style());
    const words = Array.from({ length: 1 + random.below(5) }, () => ({
      text: random.pick(WORDS),
      style: style(),
    }));
    screen.sub(rect).text(random.below(3), 0, words);
  }
}

const gridText = (grid: Grid) =>
  Array.from({ length: grid.height }, (_, y) =>
    Array.from(grid.glyphs.subarray(y * grid.width, (y + 1) * grid.width), (glyph) =>
      glyph === REST ? "" : glyphText(glyph),
    )
      .join("")
      .trimEnd(),
  ).join("\n");

const lookFor = (more: Partial<Capabilities> = {}, painted = false) => {
  const capabilities = { ...TEST_CAPABILITIES, ...more };
  return createLook(
    createEncoder(
      () => capabilities,
      (sequence) => sequence,
      () => {},
    ),
    createTheme(capabilities, painted),
    capabilities,
    painted,
  );
};

describe("difference", () => {
  it.each([false, true])("turns any screen into any other one, painted: %s", (painted) => {
    const random = randomFrom(20261230);
    const look = lookFor({}, painted);
    for (let run = 0; run < 40; run++) {
      const width = 2 + random.below(40);
      const height = 1 + random.below(6);
      const terminal = new VirtualTerminal(width, height);
      let front = new Grid(width, height);
      let back = new Grid(width, height);
      terminal.write(difference(null, front, look));
      for (let step = 0; step < 25; step++) {
        back.glyphs.set(front.glyphs);
        back.styles.set(front.styles);
        scribble(back, random);
        terminal.write(difference(front, back, look));
        const fresh = new VirtualTerminal(width, height);
        fresh.write(difference(null, back, look));
        expect(fresh.text()).toBe(gridText(back));
        expect(terminal.cells).toEqual(fresh.cells);
        [front, back] = [back, front];
      }
    }
  });

  it("writes nothing when nothing changed, and little when one letter did", () => {
    const look = lookFor();
    const front = new Grid(80, 24);
    const back = new Grid(80, 24);
    for (const grid of [front, back])
      GridSurface.whole(createFrame(grid)).text(0, 3, "some text here");
    expect(difference(front, back, look)).toBe("");
    back.put(5, 3, "T", 0, 0, 80);
    expect(difference(front, back, look)).toBe(`${String.fromCharCode(27)}[4;6HT`);
  });

  it("never relies on the width of an emoji", () => {
    const look = lookFor({ graphemeWidths: false });
    const back = new Grid(10, 1);
    back.put(0, 0, "👨‍👩‍👧ab", 0, 0, 10);
    const written = difference(null, back, look);
    // The first person alone, on cleared cells, then a move before the text goes on.
    const escape = String.fromCharCode(27);
    expect(written).toContain(`  ${escape}[1;1H👨${escape}[1;3Hab`);
    back.clear();
    back.put(0, 0, `🇩🇪|1${String.fromCodePoint(0xfe0f, 0x20e3)}|👋🏽`, 0, 0, 10);
    const terminal = new VirtualTerminal(10, 1);
    terminal.write(difference(null, back, look));
    expect(terminal.text()).toBe("DE|1 |👋");
  });

  it("keeps every column without UTF-8", () => {
    const back = new Grid(20, 1);
    back.put(0, 0, "● Größe 日本 👨‍👩‍👧 …", 0, 0, 20);
    const terminal = new VirtualTerminal(20, 1);
    terminal.write(difference(null, back, lookFor({ unicode: false })));
    expect(terminal.text()).toBe("* Grose ???? ?? ~");
  });
});
