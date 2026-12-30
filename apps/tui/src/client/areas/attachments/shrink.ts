/** Makes a picture smaller. Only PNG files, which is what a clipboard and most screenshots are; others stay as they are. */
import * as NodeZlib from "node:zlib";
import { decodePng, scale } from "../../../ui/image/png.ts";

const WHITE = [255, 255, 255] as const;

const chunk = (type: string, data: Uint8Array) => {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const frame = Buffer.alloc(body.length + 8);
  frame.writeUInt32BE(data.length, 0);
  frame.set(body, 4);
  frame.writeUInt32BE(NodeZlib.crc32(body), body.length + 4);
  return frame;
};

/** Three bytes for each pixel, row by row. */
export function encodePng(width: number, height: number, pixels: Uint8Array): Uint8Array {
  const row = width * 3;
  const rows = Buffer.alloc(height * (row + 1));
  for (let y = 0; y < height; y += 1)
    rows.set(pixels.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2], 8);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", header),
      chunk("IDAT", NodeZlib.deflateSync(rows)),
      chunk("IEND", new Uint8Array()),
    ]),
  );
}

export function shrinkPng(
  bytes: Uint8Array,
  size: { readonly width: number; readonly height: number },
  largest: number,
): Uint8Array | null {
  const factor = largest / Math.max(size.width, size.height);
  if (!(factor < 1) || largest < 1) return null;
  const pixels = decodePng(bytes);
  if (pixels === null) return null;
  const width = Math.max(1, Math.round(size.width * factor));
  const height = Math.max(1, Math.round(size.height * factor));
  const { data } = scale(pixels, width, height, WHITE);
  const colors = new Uint8Array(width * height * 3);
  for (let at = 0; at < width * height; at += 1)
    colors.set(data.subarray(at * 4, at * 4 + 3), at * 3);
  return encodePng(width, height, colors);
}
