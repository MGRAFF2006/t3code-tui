import { describe, expect, it } from "vite-plus/test";

import { createTestScreen } from "../testing.ts";
import { createText } from "../text/markdown.ts";
import type { Block } from "../types.ts";
import {
  AT_END,
  AT_START,
  drawReading,
  jump,
  markedIndex,
  type Measured,
  measureParts,
  type Part,
  type ReadingState,
  scrollBy,
  scrollTo,
  step,
  toEnd,
  topOf,
  toStart,
  turnPage,
} from "./reading.ts";

function randomFrom(seed: number) {
  let state = seed;
  return (end: number) => {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    return Math.floor((((state ^ (state >>> 13)) >>> 0) / 2 ** 32) * end);
  };
}

const rowsOf = (key: number, count: number) =>
  Array.from({ length: count }, (_, row) => `part ${key} row ${row}`).join("\n");

/** The same parts twice, once with every height known from the start and once with nothing known. */
function pages(heights: ReadonlyArray<number>, width: number) {
  const make = (known: boolean, from = 0): Array<Part> =>
    heights.map((height, i): Part => {
      const text = createText(`${from + i}`, rowsOf(from + i, height));
      // A guess that is wrong in both directions.
      const block: Block = { ...text, estimate: () => 1 + ((i * 7) % 11) };
      if (known) topOf(AT_START, measureParts([{ block }], width, 1));
      return { block, stop: i % 5 === 0, markable: i % 7 !== 3, tight: i % 6 === 2 };
    });
  return [make(true), make(false)] as const;
}

const draw = (state: ReadingState, all: Measured, rows: number) => {
  const screen = createTestScreen({ columns: 30, rows });
  screen.renderer.setView((surface) => {
    drawReading(surface, state, all, {
      focused: true,
      align: "bottom",
      onWheel: () => {},
      onMark: () => {},
    });
  });
  return screen.text();
};

type Move = (state: ReadingState, all: Measured) => ReadingState;
const moves = (below: (end: number) => number, heights: ReadonlyArray<number>): Move => {
  const by = below(2) === 0 ? 1 : -1;
  const index = below(heights.length);
  const line = below(heights[index]!);
  const key = `${index}`;
  switch (below(9)) {
    case 0:
      return (state, all) => step(state, all, by);
    case 1:
      return (state, all) => turnPage(state, all, by);
    case 2:
      return (state, all) => jump(state, all, by);
    case 3:
      return (state, all) => scrollBy(state, all, by * 3);
    case 4:
      return below(4) === 0 ? toStart : (state, all) => scrollBy(state, all, -3);
    case 5:
      return below(4) === 0 ? toEnd : (state, all) => scrollBy(state, all, 3);
    case 6:
      // As the conversation shows what it was asked for.
      return (state, all) => scrollTo({ ...state, mark: key }, all, all.starts[index]! - 2);
    case 7:
      return (state, all) =>
        scrollTo(
          { ...state, mark: key },
          all,
          all.starts[index]! + line - Math.floor(all.height / 2),
        );
    default:
      return (state) => state;
  }
};

describe("reading page", () => {
  it("shows the same as if it knew every height", () => {
    const below = randomFrom(20261230);
    for (let run = 0; run < 25; run++) {
      // Shorter pages are laid out completely.
      const count = 51 + below(60);
      const heights = Array.from(
        { length: count },
        () => (below(8) === 0 ? below(40) : below(6)) + 1,
      );
      const rows = 4 + below(16);
      const [known, unknown] = pages(heights, 30);
      let [one, other]: [ReadingState, ReadingState] = [AT_END, AT_END];
      let all = [measureParts(known, 30, rows), measureParts(unknown, 30, rows)] as const;
      for (let turn = 0; turn < 40; turn++) {
        const move = moves(below, heights);
        one = move(one, all[0]);
        other = move(other, all[1]);
        // Something changed, so the page is measured again.
        if (below(3) === 0) all = [measureParts(known, 30, rows), measureParts(unknown, 30, rows)];
        expect(draw(other, all[1], rows)).toBe(draw(one, all[0], rows));
        expect(markedIndex(other, all[1])).toBe(markedIndex(one, all[0]));
      }
    }
  });

  it("lays out only what is near the screen", () => {
    let laidOut = 0;
    const parts = Array.from({ length: 2_000 }, (_, i): Part => {
      const text = createText(`${i}`, rowsOf(i, 4));
      return {
        block: {
          ...text,
          lines: (width) => {
            laidOut++;
            return text.lines(width);
          },
        },
      };
    });
    const all = measureParts(parts, 30, 20);
    const shown = draw(AT_END, all, 20);
    expect(shown.endsWith("part 1999 row 3")).toBe(true);
    expect(laidOut).toBeLessThan(40);
    expect(all.total).toBeGreaterThan(5_000);
  });

  it("does not move while it learns heights above and below", () => {
    const [, parts] = pages(
      Array.from({ length: 80 }, (_, i) => 1 + (i % 9)),
      30,
    );
    const all = measureParts(parts, 30, 12);
    let state = scrollTo({ ...AT_END, mark: "40" }, all, all.starts[40]!);
    const before = draw(state, all, 12);
    expect(before.startsWith("   part 40 row 0") || before.startsWith("▎  part 40 row 0")).toBe(
      true,
    );
    for (let i = 0; i < 30; i++) state = scrollBy(state, all, -3);
    for (let i = 0; i < 30; i++) state = scrollBy(state, all, 3);
    expect(draw({ ...state, mark: "40" }, all, 12)).toBe(before);
  });
});
