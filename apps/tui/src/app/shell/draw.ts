/** One page from its title to the line, with a sheet above the line when one is open. */
import { columnOf, type Column, drawRule, drawTitle } from "../../ui/blocks/bars.ts";
import { createLine, drawLine, lineHeight, lineText, sizedLine } from "../../ui/blocks/line.ts";
import { drawRows, mostRows, sizedPick } from "../../ui/blocks/sheet.ts";
import { bold, inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { spansWidth } from "../../ui/text/wrap.ts";
import type { Line, Span, Surface } from "../../ui/types.ts";
import type { PlainParts } from "../plain.ts";
import type { Page, PageLine } from "../types.ts";
import {
  clickRow,
  markedRows,
  type OpenSheet,
  rowsOf,
  type SheetHost,
  takeLineStep,
  wheelRows,
} from "./sheets.ts";

export interface DrawPage {
  readonly page: Page;
  /** The keys go here. */
  readonly active: boolean;
  readonly sheet: OpenSheet | null;
  readonly host: SheetHost;
  readonly small: boolean;
  /** Rows of the whole screen, for the shares the design gives to sheets and the line. */
  readonly screen: number;
  readonly corner: ReadonlyArray<Span>;
  /** What a click does on the count at the top right, the machine beside it, and the model in the lower rule. */
  readonly onCorner: () => void;
  readonly onMachine: () => void;
  readonly onSettings: (() => void) | undefined;
  readonly busy: string | null;
  /** The list, whose hidden rows are counted as rows and by who needs the person. */
  readonly isList: boolean;
  /** Text takes all the width there is. */
  readonly wide: boolean;
  readonly copy: (text: string) => void;
  readonly closeSheets: () => void;
  /** Where its parts are, for plain mode. */
  readonly onParts: (parts: PlainParts) => void;
}

const EMPTY_LINE = createLine();
const NO_ROWS: ReturnType<Page["body"]> = { above: 0, below: 0 };

/** What stands above the line of a question. */
const aboutOf = ({ sheet, isAgain }: OpenSheet): string =>
  sheet.kind !== "ask"
    ? ""
    : [isAgain ? "You began this before. ^Z shows it as it was." : "", sheet.about ?? ""]
        .filter(Boolean)
        .join(" ");

interface Raised {
  readonly title: ReadonlyArray<Span>;
  readonly right: ReadonlyArray<Span>;
  readonly height: number;
  readonly draw: (surface: Surface) => void;
}

function raise(open: OpenSheet, width: number, options: DrawPage): Raised | null {
  const { sheet } = open;
  const { screen, small, host } = options;
  const most = mostRows(screen);
  const title: ReadonlyArray<Span> =
    typeof sheet.title === "string" ? [bold(sheet.title)] : sheet.title;
  // One empty row sets the sheet off from the line, when there is room to spare.
  const spare = (rows: number) => (small || (screen < 30 && rows > 8) || rows >= most ? 0 : 1);
  const fixed = (lines: ReadonlyArray<Line>): Raised => ({
    title,
    right: [],
    height: lines.length + spare(lines.length),
    draw: (surface) => lines.forEach((line, y) => surface.line(y, line)),
  });
  if (sheet.kind === "ask")
    // Without words its name stands in the rule right above the line.
    return aboutOf(open) === "" ? null : fixed(paragraph(aboutOf(open), width, { style: QUIET }));
  if (sheet.kind === "text") {
    const lines = sheet.lines(width);
    const height = Math.min(lines.length, most);
    const top = Math.min(open.pick.top, lines.length - height);
    if (top !== open.pick.top) open.pick = { ...open.pick, top };
    const below = lines.length - top - height;
    return {
      ...fixed(lines.slice(top, top + height)),
      right: below > 0 ? [quiet(`↓ ${below} more`)] : top > 0 ? [quiet(`↑ ${top} above`)] : [],
    };
  }
  const rows = markedRows(open);
  const said = sheet.kind === "choose" ? sheet.text : undefined;
  const words = (typeof said === "function" ? said() : said) ?? "";
  const text = words === "" ? [] : paragraph(words, width);
  const above = text.length > 0 ? text.length + 1 : 0;
  const share = sheet.kind === "pick" && sheet.long ? Math.floor(screen / 3) : most - above;
  open.pick = sizedPick(open.pick, rows.length, Math.max(1, share));
  // What stands in place of rows is a sentence, and it is read to its end.
  const empty =
    sheet.kind === "pick" && rows.length === 0
      ? paragraph(
          sheet.emptyFor?.(open.line ? lineText(open.line) : "") ??
            sheet.empty ??
            "Nothing matches.",
          width,
          { style: QUIET },
        )
      : [];
  const height = Math.max(open.pick.height, empty.length);
  const low = sheet.kind === "choose" && sheet.low === true;
  return {
    title,
    right: [],
    height: above + height + (low ? 0 : spare(above + height)),
    draw: (surface) => {
      [...text, ...(above > text.length ? [{ spans: [] }] : []), ...empty].forEach((line, y) =>
        surface.line(y, line),
      );
      drawRows(surface.sub({ x: 0, y: above, width, height }), open.pick, rows, {
        focused: true,
        empty: "",
        onClick: (index) => clickRow(open, index, host),
        onWheel: (by) => wheelRows(open, by),
      });
    },
  };
}

/** The line of the sheet on top, or that of the page. */
function lineOf(options: DrawPage, width: number): PageLine | null {
  const { sheet: open, page, active, host } = options;
  if (open?.line) {
    const { sheet } = open;
    return {
      state: open.line,
      placeholder: "placeholder" in sheet ? sheet.placeholder : "",
      focused: true,
      change: (state) => takeLineStep(open, { state, handled: true, copy: null }, host),
      focus: () => {},
    };
  }
  if (open?.sheet.kind === "text")
    return {
      state: EMPTY_LINE,
      placeholder: open.sheet.foot(width),
      focused: false,
      change: () => {},
      focus: () => {},
    };
  const line = page.line?.() ?? null;
  if (line === null) return null;
  const focused = line.focused && active && open === null;
  // Under a question no key leads there, so nothing invites to it.
  const idle = open === null ? (line.idle ?? line.placeholder) : "";
  return { ...line, focused, placeholder: focused ? line.placeholder : idle };
}

interface StatusRow {
  readonly left: ReadonlyArray<Span>;
  /** Behind that: how much is hidden below. */
  readonly more?: ReadonlyArray<Span>;
  readonly right: ReadonlyArray<Span>;
  /** What a click on the left words does. */
  readonly run?: () => void;
}

function statusOf(options: DrawPage, width: number, below: number): StatusRow {
  const { sheet: open, page, busy } = options;
  if (open?.problem) return { left: [inked(open.problem, "woke")], right: [] };
  if (open?.sheet.kind === "ask")
    return { left: aboutOf(open) !== "" ? [] : [bold(titleText(open.sheet.title))], right: [] };
  if (open?.sheet.kind === "text") return { left: [quiet(open.sheet.status)], right: [] };
  if (open?.sheet.kind === "pick") {
    const shown = rowsOf(open).filter(({ gap }) => !gap).length;
    const total = Math.max(shown, open.sheet.total?.() ?? open.sheet.rows("").length);
    return { left: [], right: [quiet(`${shown} of ${total}`)] };
  }
  const { left, right } = page.status(width);
  const state = busy === null ? left : [inked(busy, "working")];
  if (below === 0) return { left: state, right };
  // With text under the cursor End belongs to the text. Beside the list it belongs to the list.
  const line = page.line?.();
  const isText = line?.focused === true && line.state.document.text !== "";
  const latest =
    !page.stays || !options.active ? "" : isText ? ", PgDn reads on" : ", End for latest";
  const more = `${state.length > 0 ? "   " : ""}↓ ${below} more${latest}`;
  return { left: state, more: [quiet(more)], right };
}

const titleText = (title: string | ReadonlyArray<Span>) =>
  typeof title === "string" ? title : title.map(({ text }) => text).join("");

function hiddenWords(
  { above, below, aboveMore = [] }: ReturnType<Page["body"]>,
  isList: boolean,
  bare: boolean,
): ReadonlyArray<Span> {
  const words = [
    ...(above > 0 ? [`↑ ${above} ${isList ? "more" : above === 1 ? "line" : "lines"}`] : []),
    // Other pages say this above their line.
    ...(bare && below > 0 ? [`↓ ${below} more`] : []),
  ];
  return words.length > 0 ? [quiet(words.join("  ")), ...aboveMore] : [];
}

/** Draws a page into its part of the screen, down to the row above the hints. */
export function drawPage(surface: Surface, options: DrawPage): void {
  const { page, active, sheet, small, screen, isList } = options;
  const { width, height } = surface;
  const column: Column =
    options.wide || page.place === "wide" || page.place === "full"
      ? { x: 0, width }
      : columnOf(width);
  const inColumn = (y: number, rows: number) =>
    surface.sub({ x: column.x, y, width: column.width, height: rows });

  const line = lineOf(options, column.width);
  let boxed = line?.state ?? EMPTY_LINE;
  if (line) {
    boxed = sizedLine(line.state, column.width, Math.max(1, Math.floor(screen / 3)));
    if (boxed !== line.state) line.change(boxed);
  }
  const bare = page.shell !== undefined && line === null && sheet === null;
  const foot = bare ? height : height - 1 - (line ? lineHeight(boxed) : 1);
  const top = small && page.shell === undefined ? 1 : 2;

  const dock = page.dock?.() ?? null;
  let raised: Raised | null = sheet ? raise(sheet, column.width, options) : null;
  if (!raised && dock && sheet === null) {
    const most = Math.min(mostRows(screen), foot - top - 1);
    const rows = Math.min(most, dock.height(column.width, most));
    raised = {
      title: dock.title,
      right: dock.right ?? [],
      height: rows + (small || rows >= most ? 0 : 1),
      draw: (area) => dock.draw(area.sub({ x: 0, y: 0, width: area.width, height: rows })),
    };
  }
  const sheetRows = raised ? Math.min(raised.height, foot - top - 1) : 0;
  const bottom = raised ? foot - sheetRows - 1 : foot;

  const cursor = line?.focused === true;
  const seen =
    bottom > top
      ? page.body(inColumn(top, bottom - top), {
          active: active && sheet === null,
          focused: active && sheet === null && !cursor,
          small,
        })
      : NO_ROWS;

  drawTitle(surface, 0, column, page.title(), options.corner, page.beside?.());
  if (active && page.shell?.typing() === true && sheet === null) surface.rule(1, [], [], true);
  else if (top === 2) drawRule(surface, 1, column, [], hiddenWords(seen, isList, bare));
  if (sheet) {
    // A click beside the sheet closes it, and does nothing else.
    surface.hit({ x: 0, y: top, width, height: Math.max(0, bottom - top) }, (event) => {
      if (event.action === "press") options.closeSheets();
      return event.action === "press" || event.action === "release";
    });
  }
  // A sheet that says something has its rule above that, and one is enough.
  const isOneRule = sheet?.sheet.kind === "ask" && aboutOf(sheet) !== "" && sheet.problem === null;
  if (raised) {
    if (sheet?.sheet.kind === "choose" && sheet.sheet.loud === true) {
      surface.paint({ x: 0, y: bottom, width, height: 1 }, { paper: "marked" });
      surface.text(column.x + 1, bottom, raised.title);
    } else drawRule(surface, bottom, column, raised.title, raised.right, isOneRule);
    raised.draw(inColumn(bottom + 1, sheetRows));
  }
  options.onParts({
    top,
    raised: raised && { from: bottom, to: foot, isSheet: sheet !== null },
    box: foot + 1,
  });
  if (bare) return;
  const own = statusOf(options, column.width, raised ? 0 : seen.below);
  // Without a rule under the title the lower one says what is hidden above.
  const status: StatusRow =
    top === 1 && seen.above > 0 && sheet === null
      ? { ...own, right: hiddenWords({ ...seen, below: 0 }, isList, bare) }
      : own;
  const { more = [] } = status;
  const left = [...status.left, ...more];
  // What is going on is worth more than what stands beside it.
  const beside =
    spansWidth(left) + spansWidth(status.right) + 8 > column.width && left.length > 0
      ? []
      : status.right;
  if (!isOneRule) drawRule(surface, foot, column, left, beside, cursor);
  const press = (x: number, y: number, cells: number, run: (() => void) | undefined) => {
    if (!run || cells <= 0) return;
    surface.hit({ x, y, width: cells, height: 1 }, (event) => {
      if (event.action !== "press" || event.button !== "left") return false;
      run();
      return true;
    });
  };
  if (sheet === null && active) {
    const cells = spansWidth(status.left);
    // Tab goes to what waits and back, and so does a click on the words about it.
    press(column.x + 1, foot, cells, dock ? page.moves?.other : status.run);
    const edgeOf = page.moves?.edge;
    if (edgeOf) press(column.x + 1 + cells, foot, spansWidth(more), () => edgeOf("end"));
  }
  const edge = column.x + column.width - 1;
  const corner = spansWidth(options.corner);
  const machine = spansWidth(page.beside?.() ?? []);
  press(edge - corner, 0, corner, options.onCorner);
  press(edge - corner - (corner > 0 ? 3 : 0) - machine, 0, machine, options.onMachine);
  // The model stands there, unless the lower rule says what is above.
  if (status === own && sheet === null)
    press(edge - spansWidth(beside), foot, spansWidth(beside), options.onSettings);
  if (line)
    drawLine(inColumn(0, height), foot + 1, boxed, {
      focused: line.focused,
      placeholder: line.placeholder,
      onMouse: (step) => {
        if (step.copy !== null) options.copy(step.copy);
        line.change(step.state);
        line.focus();
      },
    });
  else if (page.foot)
    inColumn(foot + 1, 1).text(1, 0, page.foot(column.width), undefined, column.width - 2);
}
