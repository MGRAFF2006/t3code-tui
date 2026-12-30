/** Our events in the form of a browser, which the shared Ghostty core reads. */
import type { KeyEvent, MouseEvent } from "../../term/types.ts";

const NAMES: Record<string, string> = {
  enter: "Enter",
  escape: "Escape",
  tab: "Tab",
  backspace: "Backspace",
  delete: "Delete",
  insert: "Insert",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
};
const CODES: Record<string, string> = {
  " ": "Space",
  "-": "Minus",
  "=": "Equal",
  "[": "BracketLeft",
  "]": "BracketRight",
  "\\": "Backslash",
  ";": "Semicolon",
  "'": "Quote",
  "`": "Backquote",
  ",": "Comma",
  ".": "Period",
  "/": "Slash",
};

function codeOf(key: string): string {
  if (/^[a-z]$/.test(key)) return `Key${key.toUpperCase()}`;
  if (/^\d$/.test(key)) return `Digit${key}`;
  return CODES[key] ?? "Unidentified";
}

export function browserKey({ key, text, ctrl, alt, shift }: KeyEvent): KeyboardEvent {
  const named = NAMES[key] ?? (/^f\d+$/.test(key) ? key.toUpperCase() : undefined);
  const plain = key === "space" ? " " : key;
  const event = {
    key: named ?? text ?? (shift ? plain.toUpperCase() : plain),
    code: named ?? codeOf(plain),
    ctrlKey: ctrl,
    altKey: alt,
    shiftKey: shift,
    metaKey: false,
    repeat: false,
    isComposing: false,
    getModifierState: () => false,
  };
  return event as unknown as KeyboardEvent;
}

/** The numbers of X11: left, right, middle, wheel up, wheel down. */
export function mouseButton({ action, button }: MouseEvent): number | null {
  if (action === "wheel-up") return 4;
  if (action === "wheel-down") return 5;
  return button === null ? null : { left: 1, right: 2, middle: 3 }[button];
}
