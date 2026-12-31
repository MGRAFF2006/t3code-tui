/**
 * The line: the one place with a cursor. A narrow door to the text editor, so that pages only know what is typed.
 * State goes in and a new one comes out.
 */
import type { TerminalEvent } from "../../term/types.ts";
// Not from its index: suggestions and matching load T3's packages, which the first screen must not wait for.
import { cleared } from "../editor/browse.ts";
import { fromText, isEmpty, plainText } from "../editor/document.ts";
import { draw } from "../editor/draw.ts";
import { ignored, press, type Step } from "../editor/keys.ts";
import { point } from "../editor/mouse.ts";
import { insert, paste } from "../editor/paste.ts";
import { createEditor, type EditorState, height, place, sized } from "../editor/state.ts";
import { SYMBOLS } from "../icons.ts";
import type { Surface } from "../types.ts";

export type LineState = EditorState;
export type LineStep = Step;

/** Bar, symbol and an empty column stand before the text. */
const TEXT_AT = 3;

export const createLine = (
  options: {
    readonly text?: string;
    readonly multiline?: boolean;
    readonly secret?: boolean;
  } = {},
): LineState =>
  createEditor(
    { multiline: options.multiline ?? false, secret: options.secret ?? false },
    fromText(options.text ?? ""),
  );

/** The same line with the letters of its secret to be read, or stars again. */
export const reveal = (line: LineState): LineState => ({
  ...line,
  options: { ...line.options, revealed: !line.options.revealed },
});

export const lineText = (line: LineState): string => plainText(line.document);
export const lineIsEmpty = (line: LineState): boolean => isEmpty(line.document);
export function updateLine(line: LineState, event: TerminalEvent): LineStep {
  if (event.type === "key") return press(line, event);
  if (event.type === "mouse") return point(line, event);
  if (event.type === "paste") return { state: paste(line, event.text), handled: true, copy: null };
  return ignored(line);
}
/** As Ctrl+J does it. */
export const newLine = (line: LineState): LineState =>
  press(line, { type: "key", key: "j", ctrl: true, alt: false, shift: false, text: null }).state;

/** The line to look for something with: a word that is still there from before is marked, and typing replaces it. */
export const lineAgain = (line: LineState | null): LineState =>
  line === null ? createLine() : place(line, line.document.text.length, 0);
export const clearedLine = (line: LineState): LineState => cleared(line);

/** Another text in its place, as one step that ^Z takes back. */
export const replaced = (line: LineState, text: string): LineState =>
  insert(lineAgain(line), fromText(text));

export const withLineText = (line: LineState, text: string): LineState =>
  text === lineText(line) ? line : createLine({ text, multiline: line.options.multiline });

/** Fits the line into a column. Call before asking for the height or drawing. */
export const sizedLine = (line: LineState, width: number, most: number): LineState =>
  sized(line, Math.max(1, width - TEXT_AT), most);
export const lineHeight = (line: LineState): number => height(line);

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
  if (focused) surface.text(1, y, SYMBOLS.prompt, { ink: "accent", bold: true, icon: true });
  const rect = { x: TEXT_AT, y, width: line.width, height: lineHeight(line) };
  const area = surface.sub(rect);
  if (lineIsEmpty(line) && placeholder !== "")
    area.text(0, 0, placeholder, { ink: "quiet" }, area.width - 1);
  draw(line, area, focused);
  surface.hit({ ...rect, x: 0, width: surface.width }, (event) => {
    const step = point(line, { ...event, x: event.x - TEXT_AT });
    if (!step.handled) return false;
    onMouse(step);
    return true;
  });
}
