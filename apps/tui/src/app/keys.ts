/** Key names as the action table writes them, for old and new keyboards alike. */
import type { KeyEvent } from "../term/types.ts";

const press = (key: string, more: Partial<KeyEvent> = {}): KeyEvent => ({
  type: "key",
  key,
  ctrl: false,
  alt: false,
  shift: false,
  text: null,
  ...more,
});

/**
 * One event as the keys a person pressed. `Esc` and a quick letter arrive as Alt+letter over SSH, so that is what they
 * are. Ctrl+Enter is Ctrl+S where the terminal can tell.
 */
export function pressed(event: KeyEvent): ReadonlyArray<KeyEvent> {
  const letter = [...event.key].length === 1;
  if (event.alt && !event.ctrl && (letter || event.key === "escape"))
    return [
      press("escape"),
      letter
        ? press(event.key, {
            shift: event.shift,
            text: event.shift ? event.key.toUpperCase() : event.key,
          })
        : press("escape"),
    ];
  if (event.key === "enter" && event.ctrl) return [press("s", { ctrl: true })];
  return [event];
}

/** `ctrl+k`, `s`, `shift+g`, `?`. Shift only counts for letters, because terminals disagree about the rest. */
export function nameOf(event: KeyEvent): string {
  const { key, ctrl, alt, shift } = event;
  const letter = [...key].length === 1;
  const shifted = shift && (!letter || key.toUpperCase() !== key);
  return `${ctrl ? "ctrl+" : ""}${alt ? "alt+" : ""}${shifted ? "shift+" : ""}${key}`;
}

/** A key that would type something into a text. */
export const types = (event: KeyEvent) => event.text !== null && !event.ctrl && !event.alt;

const NAMES: Readonly<Record<string, string>> = {
  enter: "Enter",
  escape: "Esc",
  tab: "Tab",
  space: "Space",
  pageup: "PgUp",
  pagedown: "PgDn",
  home: "Home",
  end: "End",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
};

/** `^K`, `Enter`, `G`. */
export function shownKey(name: string): string {
  if (name.startsWith("ctrl+")) return `^${shownKey(name.slice(5)).toUpperCase()}`;
  // A capital letter says it by itself.
  if (name.startsWith("shift+"))
    return name.length === 7 ? name.slice(6).toUpperCase() : `Shift+${shownKey(name.slice(6))}`;
  return NAMES[name] ?? (/^f\d+$/u.test(name) ? name.toUpperCase() : name);
}
