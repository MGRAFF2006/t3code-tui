/**
 * Drawing. Screens describe what is there; the renderer finds the difference. Nothing here knows T3 or escape codes.
 * Colours are named by meaning (docs/design.md, "The look"), so theme, 16 colours and no colours are solved once.
 */
import type { Cursor, MouseEvent, Rgb } from "../term/types.ts";

export type Ink =
  | "text"
  | "quiet"
  | "rule"
  | "accent"
  | "needs"
  | "failed"
  | "woke"
  | "done"
  | "working"
  | "running"
  | "added"
  | "removed"
  | "code"
  | "keyword"
  | "string"
  | "comment"
  | "number"
  | "type"
  | "function";

export type Paper = "marked" | "selected" | "added" | "removed";

/** Colours for added and removed. The names and shades are those of the desktop app's setting `diffColorScheme`. */
export type ChangeColors = "red-green" | "blue-orange";
/** What a theme of T3 has for us. The first of several that is readable and still means the same is taken. */
export interface ThemeColors {
  readonly accent: Rgb;
  readonly failed: ReadonlyArray<Rgb>;
  readonly woke: ReadonlyArray<Rgb>;
}
/** Where the accent and the colours of the states come from. What a theme does not have is ours. */
export type ColorSource = "terminal" | "ours" | Readonly<Record<"dark" | "light", ThemeColors>>;
/** How far secondary text stands back from the rest. */
export type QuietText = "normal" | "stronger";

export interface Style {
  readonly ink?: Ink;
  readonly paper?: Paper;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly strike?: boolean;
  readonly underline?: boolean;
  readonly link?: string;
  /** The text is one of our symbols (icons.ts), which a Nerd Font may replace. */
  readonly icon?: boolean;
  /** Colours of another program, shown as they are. null is the terminal's own. Takes the place of ink and paper. */
  readonly exact?: {
    readonly fg: Rgb | number | null;
    readonly bg: Rgb | number | null;
    readonly reverse?: boolean;
  };
}

export interface Span {
  readonly text: string;
  readonly style?: Style;
}

/**
 * One screen row of text, as wide as its surface. The last cell stays empty (docs/design.md, "Grid"), so the text and
 * `right` have one cell less than the width a block is asked for.
 */
export interface Line {
  readonly spans: ReadonlyArray<Span>;
  /** Right-aligned, such as time and duration. The left side gives way with an ellipsis. */
  readonly right?: ReadonlyArray<Span>;
  /** Cells at the start that are decoration and are never copied. */
  readonly gutter?: number;
  /** This row continues the row before it, so copying joins them: directly, or with the space the break took. */
  readonly wrapped?: boolean | "space";
  /** Cells at the end of the spans that only carry a paper and are never copied. */
  readonly padding?: number;
  /** Two texts side by side, such as old and new: where the second begins, its gutter, and the end of the first. */
  readonly second?: { readonly at: number; readonly gutter: number; readonly firstEnd: number };
  /** Also uses the last cell. Only for the screens of other programs. */
  readonly full?: boolean;
  /** Whole-row background. */
  readonly paper?: Paper;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where a screen draws. All text is cleaned of control characters here, once, before it is measured. */
export interface Surface {
  readonly width: number;
  readonly height: number;
  /** Draws from x, cuts with an ellipsis at the edge or at `max`. Returns the cells used. */
  text(
    x: number,
    y: number,
    spans: ReadonlyArray<Span> | string,
    style?: Style,
    max?: number,
  ): number;
  line(y: number, line: Line): void;
  /** A rule over the whole width, with words set into it at the left and right. */
  rule(
    y: number,
    left?: ReadonlyArray<Span>,
    right?: ReadonlyArray<Span>,
    /** Letters are text below it. */
    thick?: boolean,
  ): void;
  /** Blank cells. Text drawn on them later keeps their paper unless it brings its own. */
  paint(rect: Rect, style: Style): void;
  /** A part with its own origin. May reach over the edge, for blocks that are half scrolled away; that part is cut. */
  sub(rect: Rect): Surface;
  /** The one visible cursor of the frame, a steady bar unless it says otherwise (`Cursor.shape`). */
  cursor(x: number, y: number, shape?: Cursor["shape"]): void;
  /**
   * Makes an area answer to the mouse. The last one drawn is asked first; if it returns false, the one below it is
   * asked. x and y of the event count from the top left of the area. Drag and release go where the press went.
   */
  hit(rect: Rect, onMouse: (event: MouseEvent) => boolean | void): void;
  /**
   * Text inside can be selected with the mouse; copying follows `gutter` and `wrapped`. A press inside reaches `hit`
   * areas only when the button goes up without a drag, together with its release, so that selecting is never a click.
   */
  selectable(rect: Rect): void;
  /**
   * Draws an image if the terminal can, otherwise returns false and draws nothing. Also false while a part of it is
   * scrolled away. `imageCells` in image/images.ts gives a rectangle in its proportions.
   */
  image(rect: Rect, image: { readonly id: string; readonly png: Uint8Array }): boolean;
}

/** Something that becomes lines at a width: a message, a diff, a table. The width is that of the surface. Lines are cached per block identity and width. */
export interface Block {
  readonly key: string;
  lines(width: number): ReadonlyArray<Line>;
  /** Roughly how many rows it will have, without laying it out. */
  estimate?(width: number): number;
}

export interface Renderer {
  /** Asks for a frame. Many requests become one; keys are drawn at once, streaming at most 30 times a second. */
  request(reason: "input" | "data"): void;
  setView(draw: (surface: Surface) => void): void;
  /** What the mouse has selected. The next press anywhere clears it. */
  readonly selection: { text(): string | null; clear(): void };
  stop(): void;
}
