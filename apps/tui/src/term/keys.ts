import type { KeyEvent, KeyName } from "./types.ts";

export interface Modifiers {
  readonly shift: boolean;
  readonly alt: boolean;
  readonly ctrl: boolean;
  /** Super or Hyper. Such keys belong to the desktop and are dropped. */
  readonly foreign: boolean;
  readonly capsLock: boolean;
}

export const NO_MODIFIERS: Modifiers = {
  shift: false,
  alt: false,
  ctrl: false,
  foreign: false,
  capsLock: false,
};

/** xterm and Kitty send 1 plus a bit field. */
export function modifiers(parameter: string | undefined): Modifiers {
  const bits = Math.max(0, (Number.parseInt(parameter ?? "", 10) || 1) - 1);
  return {
    shift: (bits & 1) !== 0,
    alt: (bits & (2 | 32)) !== 0,
    ctrl: (bits & 4) !== 0,
    foreign: (bits & (8 | 16)) !== 0,
    capsLock: (bits & 64) !== 0,
  };
}

export function named(key: KeyName | (string & {}), mods: Modifiers = NO_MODIFIERS): KeyEvent {
  return {
    type: "key",
    key,
    ctrl: mods.ctrl,
    alt: mods.alt,
    shift: mods.shift,
    text: key === "space" && !mods.ctrl && !mods.alt ? " " : null,
  };
}

/** Text as typed. Shift is only reported for letters, because terminals disagree about it for everything else. */
export function typed(text: string): KeyEvent {
  if (text === " ") return named("space");
  const lower = text.toLowerCase();
  const single = [...text].length === 1;
  return {
    type: "key",
    key: single ? lower : text,
    ctrl: false,
    alt: false,
    shift: single && lower !== text,
    text,
  };
}

const LETTER_KEYS: Readonly<Record<string, KeyName>> = {
  A: "up",
  B: "down",
  C: "right",
  D: "left",
  F: "end",
  H: "home",
  P: "f1",
  Q: "f2",
  R: "f3",
  S: "f4",
};

/** `CSI A` or `CSI 1;5A`, and the same letters after `ESC O`. */
export function letterKey(letter: string, mods: Modifiers): KeyEvent | null {
  const key = LETTER_KEYS[letter];
  return key === undefined ? null : named(key, mods);
}

const RXVT_ARROWS: Readonly<Record<string, KeyName>> = {
  a: "up",
  b: "down",
  c: "right",
  d: "left",
};

/** rxvt marks Shift with `CSI a` and Ctrl with `ESC O a`. */
export function rxvtArrow(letter: string, held: "shift" | "ctrl"): KeyEvent | null {
  const key = RXVT_ARROWS[letter];
  return key === undefined ? null : named(key, { ...NO_MODIFIERS, [held]: true });
}

const KEYPAD_LETTERS: Readonly<Record<string, string>> = {
  j: "*",
  k: "+",
  l: ",",
  m: "-",
  n: ".",
  o: "/",
  X: "=",
};

/** Numeric keypad in application mode, which another program may have left on. */
export function keypadKey(letter: string): KeyEvent | null {
  if (letter === "M") return named("enter");
  if (letter >= "p" && letter <= "y") return typed(String(letter.charCodeAt(0) - 112));
  const text = KEYPAD_LETTERS[letter];
  return text === undefined ? null : typed(text);
}

const TILDE_KEYS: Readonly<Record<number, string>> = {
  1: "home",
  2: "insert",
  3: "delete",
  4: "end",
  5: "pageup",
  6: "pagedown",
  7: "home",
  8: "end",
  11: "f1",
  12: "f2",
  13: "f3",
  14: "f4",
  15: "f5",
  17: "f6",
  18: "f7",
  19: "f8",
  20: "f9",
  21: "f10",
  23: "f11",
  24: "f12",
  25: "f13",
  26: "f14",
  28: "f15",
  29: "f16",
  31: "f17",
  32: "f18",
  33: "f19",
  34: "f20",
};

export function tildeKey(number: number, mods: Modifiers): KeyEvent | null {
  const key = TILDE_KEYS[number];
  return key === undefined ? null : named(key, mods);
}

const CONTROL_KEYS: Readonly<Record<number, KeyName>> = {
  8: "backspace",
  9: "tab",
  13: "enter",
  27: "escape",
  32: "space",
  127: "backspace",
};

/** A single control byte. Ctrl+H counts as Backspace, because some terminals send it for that key. */
export function controlKey(code: number): KeyEvent {
  const known = CONTROL_KEYS[code];
  if (known !== undefined) return named(known);
  const ctrl = { ...NO_MODIFIERS, ctrl: true };
  return code === 0
    ? named("space", ctrl)
    : named(String.fromCharCode(code + 64).toLowerCase(), ctrl);
}

const KITTY_KEYPAD = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "/", "*", "-", "+"];
const KITTY_KEYPAD_NAMES: ReadonlyArray<KeyName> = [
  "left",
  "right",
  "up",
  "down",
  "pageup",
  "pagedown",
  "home",
  "end",
  "insert",
  "delete",
];

/**
 * One key as a code point: Kitty's `CSI code:shifted:base ; modifiers ; text u` and xterm's `CSI 27;modifiers;code ~`.
 * Returns null for keys that mean nothing here, such as Caps Lock or a media key.
 */
export function codePointKey(
  code: number,
  mods: Modifiers,
  extra: { readonly shifted?: number; readonly base?: number; readonly text?: string } = {},
): KeyEvent | null {
  if (mods.foreign) return null;
  const known = CONTROL_KEYS[code];
  if (known === "space" && !mods.ctrl && !mods.alt) return typed(" ");
  if (known !== undefined) return named(known, mods);
  if (code >= 57344 && code <= 63743) {
    if (code >= 57376 && code <= 57398) return named(`f${code - 57376 + 13}`, mods);
    if (code === 57414) return named("enter", mods);
    if (code === 57415) return printable("=", mods, extra.text);
    if (code === 57416) return printable(",", mods, extra.text);
    const pad = KITTY_KEYPAD[code - 57399];
    if (pad !== undefined) return printable(pad, mods, extra.text);
    const name = KITTY_KEYPAD_NAMES[code - 57417];
    return name === undefined ? null : named(name, mods);
  }
  if (!(code > 32 && code <= 0x10ffff) || (code >= 0xd800 && code <= 0xdfff)) return null;
  const character = String.fromCodePoint(code);
  // Ctrl+С on a Russian layout is the C key, but Ctrl+Ö on a German one is not `;`.
  if (
    (mods.ctrl || mods.alt) &&
    extra.base !== undefined &&
    !/[\p{Script=Latin}\p{Script=Common}]/u.test(character)
  )
    return printable(String.fromCodePoint(extra.base), mods, undefined);
  const shifted = extra.shifted === undefined ? undefined : String.fromCodePoint(extra.shifted);
  return printable(mods.shift && shifted !== undefined ? shifted : character, mods, extra.text);
}

function printable(character: string, mods: Modifiers, text: string | undefined): KeyEvent | null {
  const lower = character.toLowerCase();
  const upper = character.toUpperCase();
  const cased = lower !== upper && [...upper].length === 1;
  if (!mods.ctrl && !mods.alt)
    return typed(
      text ?? (cased && mods.shift !== mods.capsLock ? upper : cased ? lower : character),
    );
  return {
    type: "key",
    key: lower,
    ctrl: mods.ctrl,
    alt: mods.alt,
    shift: cased && mods.shift,
    text: null,
  };
}
