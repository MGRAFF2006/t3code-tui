/** Reads PNG files, for terminals that want pixels instead of files. */
import * as NodeZlib from "node:zlib";

export interface Pixels {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue and alpha, one byte each. */
  readonly data: Uint8Array;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** Start and step of the seven passes of an interlaced picture. */
const PASSES = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Width and height from the first bytes, or null if this is no PNG. */
export function pngSize(png: Uint8Array): { width: number; height: number } | null {
  if (png.length < 33 || SIGNATURE.some((byte, i) => png[i] !== byte)) return null;
  const width = view(png).getUint32(16);
  const height = view(png).getUint32(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

function unfilter(
  raw: Uint8Array,
  from: number,
  rows: number,
  stride: number,
  pixel: number,
): void {
  for (let y = 0; y < rows; y++) {
    const start = from + y * (stride + 1);
    const filter = raw[start]!;
    for (let i = 1; i <= stride; i++) {
      const at = start + i;
      const left = i > pixel ? raw[at - pixel]! : 0;
      const up = y > 0 ? raw[at - stride - 1]! : 0;
      const corner = i > pixel && y > 0 ? raw[at - stride - 1 - pixel]! : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const a = Math.abs(up - corner);
        const b = Math.abs(left - corner);
        const c = Math.abs(left + up - 2 * corner);
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      raw[at] = (raw[at]! + guess) & 0xff;
    }
  }
}

/** Null if the file is damaged or of a kind we do not read. */
export function decodePng(png: Uint8Array): Pixels | null {
  const size = pngSize(png);
  if (size === null) return null;
  const { width, height } = size;
  const depth = png[24]!;
  const kind = png[25]!;
  const channels = CHANNELS[kind];
  if (channels === undefined || (depth !== 8 && depth !== 16 && !(depth < 8 && channels === 1)))
    return null;
  const parts: Array<Uint8Array> = [];
  let palette = new Uint8Array();
  let clear = new Uint8Array();
  for (let at = 8; at + 12 <= png.length;) {
    const length = view(png).getUint32(at);
    const name = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const body = png.subarray(at + 8, at + 8 + length);
    if (name === "IDAT") parts.push(body);
    else if (name === "PLTE") palette = new Uint8Array(body);
    else if (name === "tRNS") clear = new Uint8Array(body);
    else if (name === "IEND") break;
    at += length + 12;
  }

  const bits = depth * channels;
  const pixelBytes = Math.max(1, bits >> 3);
  const passes = png[28] === 1 ? PASSES : [[0, 0, 1, 1] as const];
  const sizes = passes.map(([x, y, stepX, stepY]) => {
    const columns = Math.max(0, Math.ceil((width - x) / stepX));
    const rows = columns === 0 ? 0 : Math.max(0, Math.ceil((height - y) / stepY));
    return { columns, rows, stride: Math.ceil((columns * bits) / 8) };
  });
  const expected = sizes.reduce((sum, pass) => sum + pass.rows * (pass.stride + 1), 0);
  let raw: Uint8Array;
  try {
    raw = NodeZlib.inflateSync(Buffer.concat(parts), { maxOutputLength: expected + 1024 });
  } catch {
    return null;
  }
  if (raw.length < expected) return null;

  const data = new Uint8Array(width * height * 4);
  const most = 2 ** depth - 1;
  const sampleStep = depth === 16 ? 2 : 1;
  let from = 0;
  passes.forEach(([startX, startY, stepX, stepY], pass) => {
    const { columns, rows, stride } = sizes[pass]!;
    unfilter(raw, from, rows, stride, pixelBytes);
    for (let y = 0; y < rows; y++) {
      const row = from + y * (stride + 1) + 1;
      for (let x = 0; x < columns; x++) {
        const to = ((startY + y * stepY) * width + startX + x * stepX) * 4;
        const at = row + ((x * bits) >> 3);
        if (channels > 2) {
          for (let c = 0; c < 3; c++) data[to + c] = raw[at + c * sampleStep]!;
          data[to + 3] = channels === 4 ? raw[at + 3 * sampleStep]! : 255;
          continue;
        }
        const value = depth < 8 ? (raw[at]! >> (8 - depth - ((x * depth) & 7))) & most : raw[at]!;
        if (kind === 3) {
          for (let c = 0; c < 3; c++) data[to + c] = palette[value * 3 + c] ?? 0;
          data[to + 3] = clear[value] ?? 255;
        } else {
          data.fill(depth < 8 ? Math.round((value * 255) / most) : value, to, to + 3);
          data[to + 3] = channels === 2 ? raw[at + sampleStep]! : 255;
        }
      }
    }
    from += rows * (stride + 1);
  });
  return { width, height, data };
}

/** Another size, each new pixel the mean of those it covers, on a ground of one colour. */
export function scale(
  image: Pixels,
  width: number,
  height: number,
  ground: readonly [number, number, number],
): Pixels {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const top = Math.floor((y * image.height) / height);
    const bottom = Math.max(top + 1, Math.floor(((y + 1) * image.height) / height));
    for (let x = 0; x < width; x++) {
      const left = Math.floor((x * image.width) / width);
      const right = Math.max(left + 1, Math.floor(((x + 1) * image.width) / width));
      let red = 0;
      let green = 0;
      let blue = 0;
      let count = 0;
      for (let v = top; v < bottom; v++)
        for (let u = left; u < right; u++) {
          const at = (v * image.width + u) * 4;
          const alpha = image.data[at + 3]! / 255;
          red += image.data[at]! * alpha + ground[0] * (1 - alpha);
          green += image.data[at + 1]! * alpha + ground[1] * (1 - alpha);
          blue += image.data[at + 2]! * alpha + ground[2] * (1 - alpha);
          count++;
        }
      const to = (y * width + x) * 4;
      data[to] = Math.round(red / count);
      data[to + 1] = Math.round(green / count);
      data[to + 2] = Math.round(blue / count);
      data[to + 3] = 255;
    }
  }
  return { width, height, data };
}
