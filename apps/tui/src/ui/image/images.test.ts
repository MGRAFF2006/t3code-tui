import * as NodeZlib from "node:zlib";

import { describe, expect, it } from "vite-plus/test";

import { sixel } from "../../term/pictures.ts";
import type { Capabilities } from "../../term/types.ts";
import { createTestScreen } from "../testing.ts";
import { imageCells, Images } from "./images.ts";
import { decodePng, scale } from "./png.ts";

const chunk = (name: string, body: ReadonlyArray<number> | Uint8Array) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  return Buffer.concat([length, Buffer.from(name), Buffer.from(body), Buffer.alloc(4)]);
};
const pngOf = (
  width: number,
  height: number,
  [depth, kind, interlaced = 0]: ReadonlyArray<number>,
  raw: ReadonlyArray<number>,
  extra: ReadonlyArray<Buffer> = [],
) =>
  new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", [0, 0, 0, width, 0, 0, 0, height, depth!, kind!, 0, 0, interlaced]),
      ...extra,
      chunk("IDAT", NodeZlib.deflateSync(Buffer.from(raw))),
      chunk("IEND", []),
    ]),
  );

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
/** Two by two: red above blue. The second row says what is different from the one above it. */
const SMALL = pngOf(2, 2, [8, 6], [0, ...RED, ...RED, 2, 1, 0, 255, 0, 1, 0, 255, 0]);

describe("png", () => {
  it("reads filters, palettes and interlaced files", () => {
    expect([...decodePng(SMALL)!.data]).toEqual([...RED, ...RED, ...BLUE, ...BLUE]);
    const palette = [chunk("PLTE", [255, 0, 0, 0, 0, 255]), chunk("tRNS", [255, 0])];
    expect([...decodePng(pngOf(2, 1, [1, 3], [0, 0b01000000], palette))!.data]).toEqual([
      ...RED,
      0,
      0,
      255,
      0,
    ]);
    // Grey, two by two: the first pass has one pixel, the sixth another one, the seventh the second row.
    const passes = [0, 10, 0, 20, 0, 30, 40];
    const grey = decodePng(pngOf(2, 2, [8, 0, 1], passes))!.data;
    expect([grey[0], grey[4], grey[8], grey[12]]).toEqual([10, 20, 30, 40]);
  });

  it("gives up on what is damaged", () => {
    expect(decodePng(SMALL.slice(0, 40))).toBeNull();
    expect(decodePng(new Uint8Array(50))).toBeNull();
  });
});

const showing = (capabilities: Partial<Capabilities>) => {
  const screen = createTestScreen({ columns: 20, rows: 6, capabilities });
  let y = 1;
  let words = "";
  let shown = false;
  screen.renderer.setView((surface) => {
    surface.text(0, 1, words);
    shown = y >= 0 && surface.image({ x: 4, y, width: 2, height: 1 }, { id: "a", png: SMALL });
  });
  screen.send();
  return {
    screen,
    shown: () => shown,
    change: (next: { y?: number; words?: string }) => {
      y = next.y ?? y;
      words = next.words ?? words;
      const before = screen.frames.length;
      screen.renderer.request("input");
      screen.send();
      return screen.frames.slice(before).join("");
    },
  };
};

describe("images", () => {
  it("draws two pixels per cell where nothing better exists, and leaves no trace", () => {
    const page = showing({ images: null });
    expect(page.screen.row(1)).toBe("    ▀▀");
    expect(page.screen.cell(4, 1).sequence).toBe("0;38;2;255;0;0;48;2;0;0;255");
    page.change({ words: "text" });
    expect(page.screen.row(1)).toBe("text▀▀");
    page.change({ words: "", y: 3 });
    expect(page.screen.text()).toBe("\n\n\n    ▀▀\n\n");
    page.change({ y: 6 });
    expect(page.screen.text().trim()).toBe("");
    expect(page.shown()).toBe(false);
  });

  it("sends a Kitty image once and then only moves and hides it", () => {
    const page = showing({ images: "kitty" });
    expect(page.screen.frames.join("")).toContain("a=t");
    expect(page.change({ words: "text" })).not.toContain("_G");
    const moved = page.change({ y: 2 });
    expect(moved).toContain("a=p");
    expect(moved).not.toContain("a=t");
    expect(page.change({ y: -1 })).toContain("a=d");
  });

  it("does not hand on a small file that unpacks to more than any screen", () => {
    const page = showing({ images: "kitty" });
    const huge = Uint8Array.from(SMALL);
    new DataView(huge.buffer).setUint32(16, 60_000);
    const { capabilities } = page.screen.renderer;
    expect(new Images().canShow(SMALL, capabilities)).toBe(true);
    expect(new Images().canShow(huge, capabilities)).toBe(false);
  });

  it("draws nothing where only text is possible", () => {
    expect(showing({ images: null, colors: "16" }).shown()).toBe(false);
  });

  it("keeps the proportions", () => {
    expect(imageCells(SMALL, { width: 10, height: 10 }, { width: 1, height: 2 })).toEqual({
      width: 2,
      height: 1,
    });
  });

  it("writes sixel bands with both colours", () => {
    const pixels = scale(decodePng(SMALL)!, 4, 12, [0, 0, 0]);
    const written = sixel(pixels);
    // Six full rows are the letter ~.
    expect(written).toContain('"1;1;4;12#1;2;100;0;0#1!4~$-#0;2;0;0;100#0!4~$-');
  });
});
