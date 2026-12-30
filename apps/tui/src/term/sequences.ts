import { GRAPHICS_QUERY_ID, WIDTH_PROBES } from "./capabilities.ts";

/** Every fixed sequence we send, in one place, so that what is switched on is also switched off. */
const ESC = "\x1b";
export const ST = `${ESC}\\`;
const mode = (number: number, on: boolean) => `${ESC}[?${number}${on ? "h" : "l"}`;
const ask = (number: number) => `${ESC}[?${number}$p`;
const hex = (text: string) => Buffer.from(text, "latin1").toString("hex");

export const setMode = mode;
export const ATTRIBUTES_QUERY = `${ESC}[c`;
export const REMOVE_IMAGES = `${ESC}_Ga=d,d=A,q=2${ESC}\\`;
export const STATUS_QUERY = `${ESC}[5n`;
export const FRAME_START = `${mode(2026, true)}${mode(25, false)}`;
export const FRAME_END = mode(2026, false);
export const SHOW_CURSOR = mode(25, true);
export const CURSOR_SHAPES = { own: 0, block: 2, underline: 4, bar: 6 } as const;
/** xterm takes 0 for a blinking block, whatever the person has set, so it is asked before we change anything. */
export const SHAPE_QUERY = `${ESC}P$q q${ESC}\\`;
export const cursorShape = (number: number) => `${ESC}[${number} q`;

/** Mouse: buttons, drags and wheel in cells. No plain movement, which would flood a slow link. */
const MODES = [2004, 1004, 1002, 1006];

/**
 * Title kept, other screen, no automatic wrap, paste, focus, mouse, then the keyboard: first xterm's way, then
 * Kitty's with other layouts reported. Terminals ignore what they do not know, so nothing waits for an answer.
 */
export function enter(simple: boolean): string {
  if (simple) return `${mode(1049, true)}${mode(7, false)}${mode(2004, true)}`;
  return `${ESC}[22;0t${mode(1049, true)}${mode(7, false)}${MODES.map((number) => mode(number, true)).join("")}${ESC}[>4;1m${ESC}[>5u`;
}

/** Undoes `enter`. The keyboard is put back before the screen changes, because each screen has its own. */
export function leave(simple: boolean, extra: string): string {
  const screen = `${ESC}[0m${mode(7, true)}${SHOW_CURSOR}${mode(1049, false)}`;
  // An old console has only one screen.
  if (simple) return `${extra}${mode(2004, false)}${ESC}[2J${ESC}[H${screen}`;
  return `${FRAME_END}${extra}${ESC}[<u${ESC}[>4m${MODES.toReversed()
    .map((number) => mode(number, false))
    .join("")}${ESC}]8;;${ST}${screen}${ESC}[23;0t`;
}

/** Drawn under the first frame, inside the same write, so nobody sees it. */
export function probes(simple: boolean): string {
  const texts = simple ? WIDTH_PROBES.slice(0, 1) : WIDTH_PROBES;
  const measure = texts.map(({ row, text }) => `${ESC}[${row};1H${text}${ESC}[6n`).join("");
  return `${simple ? "" : `${SHAPE_QUERY}${ask(2027)}${mode(2027, true)}`}${measure}`;
}

export const colorQueries = (palette: boolean) =>
  `${ESC}]10;?${ST}${ESC}]11;?${ST}${palette ? Array.from({ length: 16 }, (_, index) => `${ESC}]4;${index};?${ST}`).join("") : ""}`;

const TERMCAP = ["RGB", "Tc", "Smulx", "Su", "Ms"];

/** The first round. The attributes come last: every terminal answers them, so what is missing then is not there. */
export function questions(simple: boolean): string {
  if (simple) return `${STATUS_QUERY}${ATTRIBUTES_QUERY}`;
  return [
    STATUS_QUERY,
    `${ESC}[>q`,
    `${ESC}[?u`,
    `${ESC}[?4m`,
    [2026, 2031, 2048, 1016, 1036, 1039].map(ask).join(""),
    colorQueries(true),
    `${ESC}[16t${ESC}[14t`,
    TERMCAP.map((name) => `${ESC}P+q${hex(name)}${ST}`).join(""),
    // The style is set, read back and dropped again.
    `${ESC}[0;4:3;48;2;1;2;3m${ESC}P$qm${ST}${ESC}[0m`,
    `${ESC}[>c`,
    ATTRIBUTES_QUERY,
  ].join("");
}

/**
 * The second round, once we know who is listening: tmux takes an image command for a window title. `wrap` passes it
 * through to the terminal outside.
 */
export const laterQuestions = (wrap: (sequence: string) => string) =>
  [
    `${ESC}_Gi=${GRAPHICS_QUERY_ID},s=1,v=1,a=q,t=d,f=24;AAAA${ST}`,
    `${ESC}]99;i=t3:p=?;${ST}`,
    `${ESC}]22;?pointer${ST}`,
  ]
    .map(wrap)
    .join("");

/** tmux hands on what stands between these, with each Esc doubled. */
export const throughTmux = (sequence: string) =>
  `${ESC}Ptmux;${sequence.replaceAll(ESC, ESC + ESC)}${ST}`;
