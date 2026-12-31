/** The last row: hints, or what there is to say in their place. */
import { drawHints } from "../../ui/blocks/bars.ts";
import { bold, inked, quiet } from "../../ui/blocks/text.ts";
import { wrap } from "../../ui/text/wrap.ts";
import type { Span, Surface } from "../../ui/types.ts";
import type { App } from "../types.ts";
import type { Feedback } from "./feedback.ts";
import { type OpenSheet, type SheetHost, sheetHints } from "./sheets.ts";
import { hintsOf } from "./table.ts";

type Notice = ReturnType<Feedback["notice"]>;
type Rows = ReadonlyArray<ReadonlyArray<Span>>;

/** A failure is said in full. When it does not fit in the last row, the page gives up one or two. */
export function noticeRows(notice: Notice, width: number): Rows {
  if (!notice) return [[]];
  const again =
    notice.kind !== "armed" && notice.run !== null
      ? [{ text: "   " }, bold("^R"), quiet(` ${notice.does}`)]
      : [];
  const text = inked(
    notice.fits?.(width - 2) ?? notice.text,
    notice.kind === "said" ? "text" : "woke",
  );
  if (notice.kind !== "failed" && !notice.stays) return [[text, ...again]];
  return wrap([text, ...again], width - 2)
    .slice(0, 3)
    .map(({ spans }) => spans);
}

export function drawBottom(
  surface: Surface,
  options: {
    readonly app: App;
    readonly sheet: OpenSheet | null;
    readonly host: SheetHost;
    /** Letters are text here. */
    readonly typing: boolean;
    readonly notice: Notice;
    readonly rows: Rows;
    /** The key that acts in a moment. */
    readonly waiting: string | null;
  },
): void {
  const { app, sheet, host, typing, notice, rows, waiting } = options;
  const { width, height } = surface;
  const page = app.page();
  const all = app.table.find(typing || sheet?.sheet.kind === "text" ? "app.commands" : "app.keys");
  const right = (() => {
    if (sheet === null && page.shell?.typing() === true)
      return { keys: "", label: "all other keys go to the shell" };
    if (sheet?.sheet.kind === "pick" && sheet.sheet.right && width >= 80) return sheet.sheet.right;
    if (sheet?.sheet.kind === "pick" && sheet.sheet.isPalette === true) return null;
    // Without a cursor the letters of a form or a question are its own.
    if (sheet?.sheet.kind === "text" || (sheet !== null && !typing) || (typing && width < 80))
      return null;
    return all
      ? {
          keys: app.table.keyOf(all),
          label: typing ? "all commands" : "all keys",
          run: () => app.table.run(all.id),
        }
      : null;
  })();
  if (!notice) {
    drawHints(
      surface,
      height - 1,
      sheet
        ? sheetHints(sheet, host)
        : hintsOf(app, page.hints()).map((hint) =>
            hint.keys === waiting ? { ...hint, waits: true } : hint,
          ),
      right,
    );
    return;
  }
  const isFull = notice.kind === "failed" || notice.stays;
  if (!isFull) drawHints(surface, height - 1, [], right);
  const room = width - 2 - (right ? right.keys.length + right.label.length + 4 : 0);
  rows.forEach((spans, index) =>
    surface.text(1, height - rows.length + index, spans, undefined, isFull ? width - 2 : room),
  );
}
