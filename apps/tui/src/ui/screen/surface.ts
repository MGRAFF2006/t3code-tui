/** A part of the grid that screens draw on. All text is cleaned and measured here. */
import type { Cursor, MouseEvent } from "../../term/types.ts";
import { nerdIcon } from "../icons.ts";
import { measure, take } from "../text/cells.ts";
import { clean } from "../text/clean.ts";
import type { Line, Rect, Span, Style, Surface } from "../types.ts";
import type { PlacedImage } from "../image/images.ts";
import { type Grid, imageGlyph } from "./grid.ts";
import type { RowInfo } from "./selection.ts";
import { styleNumber } from "./style.ts";

export interface HitArea {
  /** The visible part, in cells of the screen. */
  readonly rect: Rect;
  /** Where the area begins, also when that is outside of the visible part. */
  readonly x: number;
  readonly y: number;
  readonly onMouse: (event: MouseEvent) => boolean | void;
}

/** What drawing one frame produces besides cells. */
export interface Frame {
  readonly grid: Grid;
  readonly nerd: boolean;
  cursor: Cursor | null;
  readonly hits: Array<HitArea>;
  readonly selectable: Array<Rect>;
  readonly rows: Array<RowInfo>;
  readonly images: Array<PlacedImage>;
  readonly canShow: (png: Uint8Array) => boolean;
}

export const createFrame = (
  grid: Grid,
  nerd = false,
  canShow: Frame["canShow"] = () => false,
): Frame => ({
  grid,
  nerd,
  cursor: null,
  hits: [],
  selectable: [],
  rows: [],
  images: [],
  canShow,
});

const NONE: ReadonlyArray<Span> = [];
const RULE_STYLE = styleNumber({ ink: "rule" });
const THICK_STYLE = styleNumber({ ink: "accent", bold: true });
const widthOf = (spans: ReadonlyArray<Span>) => {
  let width = 0;
  for (const span of spans) width += measure(span.text);
  return width;
};

export class GridSurface implements Surface {
  readonly width: number;
  readonly height: number;
  private readonly frame: Frame;
  private readonly x: number;
  private readonly y: number;
  /** What may be drawn on, in cells of the screen. */
  private readonly clip: Rect;

  constructor(frame: Frame, rect: Rect, clip: Rect) {
    this.frame = frame;
    this.x = rect.x;
    this.y = rect.y;
    this.width = Math.max(0, rect.width);
    this.height = Math.max(0, rect.height);
    this.clip = clip;
  }

  static whole(frame: Frame): GridSurface {
    const rect = { x: 0, y: 0, width: frame.grid.width, height: frame.grid.height };
    return new GridSurface(frame, rect, rect);
  }

  private visible(rect: Rect): Rect {
    const x = Math.max(this.x + rect.x, this.clip.x);
    const y = Math.max(this.y + rect.y, this.clip.y);
    const right = Math.min(this.x + rect.x + rect.width, this.clip.x + this.clip.width);
    const bottom = Math.min(this.y + rect.y + rect.height, this.clip.y + this.clip.height);
    return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
  }

  text(
    x: number,
    y: number,
    content: ReadonlyArray<Span> | string,
    style?: Style,
    max = this.width - x,
  ): number {
    const spans = typeof content === "string" ? [{ text: content }] : content;
    const room = Math.min(max, this.width - x);
    if (room <= 0) return 0;
    const total = widthOf(spans);
    const row = this.y + y;
    if (row < this.clip.y || row >= this.clip.y + this.clip.height) return Math.min(total, room);
    const base = styleNumber(style);
    const from = this.clip.x;
    const limit = Math.min(this.x + x + room, this.clip.x + this.clip.width);
    // The last cell belongs to the ellipsis if not everything fits.
    let left = total > room ? room - 1 : room;
    let at = this.x + x;
    for (const span of spans) {
      const number = styleNumber(span.style, base);
      const text =
        this.frame.nerd && span.style?.icon === true ? nerdIcon(span.text) : clean(span.text);
      const width = measure(text);
      if (width > left || (total > room && width === left)) {
        const cut = total > room ? `${take(text, left).trimEnd()}…` : take(text, left);
        return this.frame.grid.put(at, row, cut, number, from, limit) - this.x - x;
      }
      at = this.frame.grid.put(at, row, text, number, from, limit);
      left -= width;
    }
    return at - this.x - x;
  }

  line(y: number, line: Line): void {
    if (line.paper !== undefined)
      this.paint({ x: 0, y, width: this.width, height: 1 }, { paper: line.paper });
    const right = line.right ?? NONE;
    const edge = line.full ? this.width : this.width - 1;
    const width = right.length === 0 ? 0 : widthOf(right);
    const used = this.text(0, y, line.spans, undefined, width === 0 ? edge : edge - width - 1);
    if (width > 0) this.text(Math.max(0, edge - width), y, right, undefined, Math.min(width, edge));
    const { second, gutter = 0, wrapped = false, padding = 0 } = line;
    const end = this.x + used - padding;
    this.frame.rows.push({
      y: this.y + y,
      x: this.x,
      gutter,
      end: second === undefined ? end : this.x + second.firstEnd,
      wrapped,
      ...(second && { second: { at: second.at, gutter: second.gutter, end } }),
    });
  }

  rule(
    y: number,
    left: ReadonlyArray<Span> = NONE,
    right: ReadonlyArray<Span> = NONE,
    thick = false,
  ): void {
    const row = this.visible({ x: 0, y, width: this.width, height: 1 });
    if (row.height === 0) return;
    const [sign, style] = thick ? ["━", THICK_STYLE] : ["─", RULE_STYLE];
    this.frame.grid.put(row.x, row.y, sign.repeat(row.width), style, row.x, row.x + row.width);
    const rightWidth = right.length > 0 ? widthOf(right) : 0;
    const room = this.width - 4 - (rightWidth > 0 ? rightWidth + 3 : 0);
    if (left.length > 0 && room > 0) {
      const used = this.text(1, y, left, undefined, room);
      this.text(0, y, " ");
      this.text(1 + used, y, " ");
    }
    if (rightWidth > 0) {
      const start = Math.max(1, this.width - 1 - rightWidth);
      this.text(start - 1, y, " ");
      this.text(start, y, right, undefined, this.width - 1 - start);
      this.text(this.width - 1, y, " ");
    }
  }

  paint(rect: Rect, style: Style): void {
    const { x, y, width, height } = this.visible(rect);
    this.frame.grid.fill(x, y, width, height, styleNumber(style));
  }

  sub(rect: Rect): Surface {
    return new GridSurface(
      this.frame,
      { ...rect, x: this.x + rect.x, y: this.y + rect.y },
      this.visible(rect),
    );
  }

  cursor(x: number, y: number, shape?: Cursor["shape"]): void {
    const { width, height } = this.visible({ x, y, width: 1, height: 1 });
    this.frame.cursor =
      width > 0 && height > 0 ? { x: this.x + x, y: this.y + y, ...(shape && { shape }) } : null;
  }

  hit(rect: Rect, onMouse: (event: MouseEvent) => boolean | void): void {
    const visible = this.visible(rect);
    if (visible.width === 0 || visible.height === 0) return;
    this.frame.hits.push({ rect: visible, x: this.x + rect.x, y: this.y + rect.y, onMouse });
  }

  selectable(rect: Rect): void {
    const visible = this.visible(rect);
    if (visible.width > 0 && visible.height > 0) this.frame.selectable.push(visible);
  }

  image(rect: Rect, image: { readonly id: string; readonly png: Uint8Array }): boolean {
    const visible = this.visible(rect);
    const whole = visible.width === rect.width && visible.height === rect.height;
    if (!whole || rect.width < 1 || rect.height < 1 || !this.frame.canShow(image.png)) return false;
    const { grid } = this.frame;
    this.paint(rect, {});
    for (let y = visible.y; y < visible.y + visible.height; y++) {
      const from = y * grid.width + visible.x;
      grid.glyphs.fill(imageGlyph(image.id), from, from + visible.width);
    }
    this.frame.images.push({ ...image, rect: visible });
    return true;
  }
}
