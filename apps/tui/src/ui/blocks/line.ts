/**
 * The line: the one place with a cursor. A narrow door to the text editor, so that pages only know what is typed.
 * State goes in and a new one comes out.
 */
import type { TerminalEvent } from "../../term/types.ts";
import * as Editor from "../editor/index.ts";
import { SYMBOLS } from "../icons.ts";
import type { Surface } from "../types.ts";

export type LineState = Editor.EditorState;
export type LineStep = Editor.Step;

/** Bar, symbol and an empty column stand before the text. */
const TEXT_AT = 3;

export const createLine = (
  options: { readonly text?: string; readonly multiline?: boolean } = {},
): LineState =>
  Editor.createEditor(
    { multiline: options.multiline ?? false },
    Editor.fromText(options.text ?? ""),
  );

export const lineText = (line: LineState): string => Editor.plainText(line.document);
export const lineIsEmpty = (line: LineState): boolean => Editor.isEmpty(line.document);
export const updateLine = (line: LineState, event: TerminalEvent): LineStep =>
  Editor.update(line, event);
export const clearedLine = (line: LineState): LineState => Editor.cleared(line);

export const withLineText = (line: LineState, text: string): LineState =>
  text === lineText(line) ? line : createLine({ text, multiline: line.options.multiline });

/** Fits the line into a column. Call before asking for the height or drawing. */
export const sizedLine = (line: LineState, width: number, most: number): LineState =>
  Editor.sized(line, Math.max(1, width - TEXT_AT), most);
export const lineHeight = (line: LineState): number => Editor.height(line);

/** `y` is the first row. The hint shows while nothing is typed. */
export function drawLine(
  surface: Surface,
  y: number,
  line: LineState,
  options: {
    readonly focused: boolean;
    readonly placeholder: string;
    readonly onMouse: (step: LineStep) => void;
  },
): void {
  const { focused, placeholder, onMouse } = options;
  surface.text(
    1,
    y,
    SYMBOLS.prompt,
    focused ? { ink: "accent", bold: true, icon: true } : { ink: "rule", icon: true },
  );
  const rect = { x: TEXT_AT, y, width: line.width, height: lineHeight(line) };
  const area = surface.sub(rect);
  if (lineIsEmpty(line) && placeholder !== "")
    area.text(0, 0, placeholder, { ink: "quiet" }, area.width - 1);
  Editor.draw(line, area, focused);
  surface.hit({ ...rect, x: 0, width: surface.width }, (event) => {
    const step = Editor.update(line, { ...event, x: event.x - TEXT_AT });
    if (!step.handled) return false;
    onMouse(step);
    return true;
  });
}
