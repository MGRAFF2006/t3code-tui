/** The fixed rows of every page: title line, rules with words in them, and the hints. */
import { measure, shorten } from "../text/cells.ts";
import type { Span, Surface } from "../types.ts";
import { spansWidth } from "../text/wrap.ts";
import { bold, quiet } from "./text.ts";

/** The part of a region that text may use. Rules reach over the whole region. */
export interface Column {
  readonly x: number;
  readonly width: number;
}

/** Longer lines are hard to follow back to the next one. */
export const WIDEST = 108;

export function columnOf(width: number): Column {
  const used = Math.min(width, WIDEST);
  return { x: Math.floor((width - used) / 2), width: used };
}

/** A rule over the whole surface with words at the edges of the column. */
export function drawRule(
  surface: Surface,
  y: number,
  column: Column,
  left: ReadonlyArray<Span> = [],
  right: ReadonlyArray<Span> = [],
  thick = false,
): void {
  surface.rule(y, [], [], thick);
  if (left.length + right.length === 0) return;
  surface.sub({ x: column.x, y, width: column.width, height: 1 }).rule(0, left, right, thick);
}

export interface Title {
  readonly text: string;
  /** The project, or what else says where this is. */
  readonly where?: string;
  /** The machine of that project, where more than one is known. */
  readonly machine?: string | undefined;
  /** Behind that, in colours of its own: `+42 −11`. */
  readonly more?: ReadonlyArray<Span>;
  /** Stands for `where` when that does not fit. */
  readonly short?: string;
  /** `where` also stands in a narrow window. */
  readonly always?: boolean;
}

/** Below this there is only room for the title itself. */
const WHERE_FROM = 61;

/** Less than this of a project or machine name says nothing. */
const LEAST = 6;
/** In a narrow window it only stands if this much of it does. */
const LEAST_NARROW = 12;

/** `scoreb… on laptop`: the project gives way first, because the machine is what differs. */
function placeIn({ where = "", machine }: Title, room: number): string {
  if (machine === undefined) return where;
  if (where === "") return machine;
  const end = ` on ${machine}`;
  const left = room - measure(end);
  if (measure(where) <= left) return `${where}${end}`;
  return left < 4 ? end.trim() : `${shorten(where, left)}${end}`;
}

/** `right` always has its place. The title comes next, then `beside` it, then `soft`, such as the machine. */
export function drawTitle(
  surface: Surface,
  y: number,
  column: Column,
  title: Title,
  right: ReadonlyArray<Span>,
  soft: ReadonlyArray<Span> = [],
): void {
  const { x, width } = column;
  const rightWidth = spansWidth(right);
  const room = width - 2 - (rightWidth ? rightWidth + 3 : 0);
  const used = surface.text(x + 1, y, title.text, { bold: true }, room);
  if (rightWidth) surface.text(x + width - 1 - rightWidth, y, right);
  let left = room - used;
  // A name that always stands there leaves room for what is wrong.
  const kept = title.always === true && soft.length > 0 ? spansWidth(soft) + 3 : 0;
  const most = left - 3 - kept;
  const isNarrow = width < WHERE_FROM;
  const fits = title.short === undefined || measure(title.where ?? "") <= most;
  const place = fits ? placeIn(title, most) : title.short!;
  const where: ReadonlyArray<Span> =
    (!isNarrow || title.always === true) && (place !== "" || title.more)
      ? [quiet(place), ...(title.more ?? [])]
      : [];
  if (where.length > 0 && most >= (isNarrow ? Math.min(spansWidth(where), LEAST_NARROW) : LEAST))
    left -= 3 + surface.text(x + 1 + used + 3, y, where, undefined, most);
  const softWidth = Math.min(spansWidth(soft), left - 3);
  if (softWidth >= LEAST) surface.text(x + 1 + room - softWidth, y, soft, undefined, softWidth);
}

export interface Hint {
  readonly keys: string;
  readonly label: string;
  /** Its key was pressed and acts in a moment. */
  readonly waits?: boolean;
  /** The way out keeps its place when others have to go. */
  readonly out?: boolean;
  readonly run?: () => void;
}

const BETWEEN = 3;
const hintWidth = ({ keys, label }: Hint) => measure(keys) + 1 + measure(label);
const lengthOf = (hints: ReadonlyArray<Hint>) =>
  hints.reduce((sum, hint) => sum + hintWidth(hint) + BETWEEN, -BETWEEN);

/** The most useful keys that fit, first things first. */
export function fittingHints(hints: ReadonlyArray<Hint>, room: number): ReadonlyArray<Hint> {
  const kept = [...hints];
  while (kept.length > 1 && lengthOf(kept) > room)
    kept.splice(
      kept.findLastIndex((hint) => !hint.out),
      1,
    );
  return kept;
}

export function drawHints(
  surface: Surface,
  y: number,
  hints: ReadonlyArray<Hint>,
  right: Hint | null,
): void {
  const { width } = surface;
  const rightWidth = right ? hintWidth(right) : 0;
  const draw = (hint: Hint, x: number) => {
    const label = ` ${hint.label}`;
    surface.text(x, y, [bold(hint.keys), hint.waits ? bold(label) : quiet(label)]);
    const { run } = hint;
    if (run)
      surface.hit({ x, y, width: hintWidth(hint), height: 1 }, (event) => {
        if (event.action !== "press" || event.button !== "left") return false;
        run();
        return true;
      });
  };
  let x = 1;
  for (const hint of fittingHints(hints, width - 2 - (right ? rightWidth + BETWEEN : 0))) {
    draw(hint, x);
    x += hintWidth(hint) + BETWEEN;
  }
  if (right) draw(right, width - 1 - rightWidth);
}
