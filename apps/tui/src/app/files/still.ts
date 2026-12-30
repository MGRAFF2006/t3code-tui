/** What has no lines: a picture, or words about a file that only another program can show. */
import type { Capabilities } from "../../term/types.ts";
import { QUIET } from "../../ui/blocks/text.ts";
import { imageCells } from "../../ui/image/images.ts";
import type { Surface } from "../../ui/types.ts";
import type { Loaded } from "./content.ts";
import { isArchive, kindName, sizeOf } from "./kinds.ts";

export const drawWords = (surface: Surface, rows: ReadonlyArray<string>) =>
  rows.forEach((row, y) => surface.text(3, y + 1, row, y === 0 ? {} : QUIET, surface.width - 4));

export function drawStill(surface: Surface, { file, png }: Loaded, screen: Capabilities): void {
  const kind = kindName(file.path);
  if (png !== null) {
    const { width, height } = surface;
    const room = { width: Math.max(1, width - 4), height: Math.max(1, height - 3) };
    const cells = imageCells(png, room, screen.cellPixels);
    const id = `${file.fullPath}:${png.length}`;
    if (cells && surface.image({ x: 3, y: 1, ...cells }, { id, png }))
      surface.text(3, cells.height + 2, `${sizeOf(png.length)}, b opens it in the browser`, QUIET);
    else
      drawWords(surface, [
        `A picture, ${sizeOf(png.length)}.`,
        "This terminal cannot show it. b opens it in the browser.",
      ]);
    return;
  }
  drawWords(surface, [
    `${kind ?? "Not a text file"}${file.bytes > 0 ? `, ${sizeOf(file.bytes)}` : ""}.`,
    isArchive(file.path)
      ? "Enter looks inside. m has “Save a copy”."
      : kind
        ? "b opens it in the browser. m has “Save a copy”."
        : "Nothing here can show it. m has “Save a copy”.",
  ]);
}
