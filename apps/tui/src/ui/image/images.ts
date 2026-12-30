/**
 * Shows pictures over cells the text layer keeps free. A picture is sent again only when its cells were written, and
 * with the Kitty protocol only moved.
 */
import { iterm2, type Pixels, sixel } from "../../term/pictures.ts";
import type { Capabilities, FrameEncoder } from "../../term/types.ts";
import type { Rect } from "../types.ts";
import type { Grid } from "../screen/grid.ts";
import { halfBlocks } from "./half-blocks.ts";
import { decodePng, pngSize, scale } from "./png.ts";

export interface PlacedImage {
  readonly id: string;
  readonly png: Uint8Array;
  readonly rect: Rect;
}

type Form = "kitty" | "iterm2" | "sixel" | "blocks";

/** A larger file would hold up the keys on its way to the terminal. */
const MOST_BYTES = 4_000_000;
const MOST_KEPT = 24;
/** Reading pixels stops the keyboard, about a fifth of a second for a million. Only needed without Kitty or iTerm2. */
const MOST_PIXELS = 4_000_000;
/** Kitty and iTerm2 unpack the file themselves. A small file can hold a picture that fills all of their memory. */
const MOST_UNPACKED = 40_000_000;
const LONGEST_SIDE = 10_000;
/** Any number that other programs in the same terminal are unlikely to use. */
const FIRST_NUMBER = 7_433_000;

export function formFor(capabilities: Capabilities): Form | null {
  if (capabilities.images === "sixel" && capabilities.cellPixels === null) return "blocks";
  if (capabilities.images !== null) return capabilities.images;
  const colored = capabilities.colors === "true" || capabilities.colors === "256";
  return colored && capabilities.unicode ? "blocks" : null;
}

/** The cells a picture takes in its own proportions, no larger than it is and no larger than allowed. */
export function imageCells(
  png: Uint8Array,
  most: { readonly width: number; readonly height: number },
  cellPixels: Capabilities["cellPixels"],
): { readonly width: number; readonly height: number } | null {
  const size = pngSize(png);
  if (size === null) return null;
  const cell = cellPixels ?? { width: 10, height: 20 };
  const width = size.width / cell.width;
  const height = size.height / cell.height;
  const share = Math.min(1, most.width / width, most.height / height);
  return {
    width: Math.max(1, Math.min(most.width, Math.round(width * share))),
    height: Math.max(1, Math.min(most.height, Math.round(height * share))),
  };
}

const samePlace = (one: Rect, other: Rect) =>
  one.x === other.x &&
  one.y === other.y &&
  one.width === other.width &&
  one.height === other.height;

export class Images {
  private shown: ReadonlyArray<PlacedImage> = [];
  /** Kitty: our number for each picture the terminal has. */
  private numbers = new Map<string, number>();
  private last: {
    readonly shown: ReadonlyArray<PlacedImage>;
    readonly numbers: Map<string, number>;
  } | null = null;
  private nextNumber = FIRST_NUMBER;
  /** The other forms: what to write for a picture at a size. */
  private readonly written = new Map<string, string>();
  private readonly decoded = new Map<string, Pixels | null>();

  canShow(png: Uint8Array, capabilities: Capabilities): boolean {
    const form = formFor(capabilities);
    const size = pngSize(png);
    if (form === null || size === null || png.length > MOST_BYTES) return false;
    if (Math.max(size.width, size.height) > LONGEST_SIDE) return false;
    const isPassedOn = form === "kitty" || form === "iterm2";
    return size.width * size.height <= (isPassedOn ? MOST_UNPACKED : MOST_PIXELS);
  }

  /** What to write behind the text of a frame. `front` is null if the screen was cleared. */
  update(
    next: ReadonlyArray<PlacedImage>,
    front: Grid | null,
    back: Grid,
    capabilities: Capabilities,
    encode: FrameEncoder,
  ): string {
    if (next.length === 0 && this.shown.length === 0) return "";
    this.last = { shown: this.shown, numbers: new Map(this.numbers) };
    const form = formFor(capabilities);
    const before = front === null ? [] : this.shown;
    let out = "";
    if (form === "kitty") {
      for (const image of this.shown)
        if (!next.some((each) => each.id === image.id))
          out += encode.image.hide(this.numberOf(image.id));
      for (const image of next) {
        const known = this.numbers.has(image.id);
        const number = this.numberOf(image.id);
        if (!known) out += encode.image.transmit(number, image.png);
        const old = before.find((each) => each.id === image.id);
        if (old === undefined || !samePlace(old.rect, image.rect))
          out += encode.image.place(number, image.rect);
      }
      for (const [id, number] of this.numbers) {
        if (this.numbers.size <= MOST_KEPT) break;
        if (next.some((each) => each.id === id)) continue;
        out += encode.image.remove(number);
        this.numbers.delete(id);
      }
    } else if (form !== null) {
      for (const image of next) {
        const old = before.find((each) => each.id === image.id);
        const isThere = old !== undefined && samePlace(old.rect, image.rect);
        if (isThere && front !== null && !wasWritten(image.rect, front, back)) continue;
        out += this.draw(image, form, capabilities, encode);
      }
    }
    this.shown = next;
    return out;
  }

  /** The terminal did not take the frame `update` was for. */
  undo(): void {
    if (this.last === null) return;
    this.shown = this.last.shown;
    this.numbers = this.last.numbers;
    this.last = null;
  }

  /** The terminal has lost what it knew, for example because another program had the screen. */
  forget(): void {
    this.shown = [];
    this.numbers.clear();
    this.written.clear();
  }

  private numberOf(id: string): number {
    let number = this.numbers.get(id);
    if (number === undefined) this.numbers.set(id, (number = this.nextNumber++));
    return number;
  }

  private draw(
    { id, png, rect }: PlacedImage,
    form: Exclude<Form, "kitty">,
    capabilities: Capabilities,
    encode: FrameEncoder,
  ): string {
    const place = form === "blocks" ? `${rect.x},${rect.y}` : "";
    const key = `${form} ${rect.width}x${rect.height} ${place} ${id}`;
    const move = encode.moveTo(rect.x, rect.y);
    const known = this.written.get(key);
    if (known !== undefined) return move + known;
    if (this.written.size >= MOST_KEPT) this.written.clear();
    const written =
      form === "iterm2"
        ? iterm2(png, rect.width, rect.height)
        : this.fromPixels(id, png, rect, form, capabilities, encode);
    this.written.set(key, written);
    return move + written;
  }

  private fromPixels(
    id: string,
    png: Uint8Array,
    rect: Rect,
    form: "sixel" | "blocks",
    capabilities: Capabilities,
    encode: FrameEncoder,
  ): string {
    let pixels = this.decoded.get(id);
    if (pixels === undefined) {
      if (this.decoded.size >= 4) this.decoded.clear();
      this.decoded.set(id, (pixels = decodePng(png)));
    }
    if (pixels === null) return "";
    const cell = form === "blocks" ? { width: 1, height: 2 } : capabilities.cellPixels!;
    const scaled = scale(
      pixels,
      rect.width * cell.width,
      // Sixel comes in bands of six rows. A started one would run into the row below.
      form === "sixel"
        ? Math.max(6, Math.floor((rect.height * cell.height) / 6) * 6)
        : rect.height * cell.height,
      capabilities.background ?? (capabilities.dark ? [0, 0, 0] : [255, 255, 255]),
    );
    return form === "blocks" ? halfBlocks(scaled, rect.x, rect.y, encode) : sixel(scaled);
  }
}

function wasWritten(rect: Rect, front: Grid, back: Grid): boolean {
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    const from = y * back.width + rect.x;
    for (let i = from; i < from + rect.width; i++)
      if (front.glyphs[i] !== back.glyphs[i] || front.styles[i] !== back.styles[i]) return true;
  }
  return false;
}
