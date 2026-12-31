/**
 * Words that sound like a yes at an approval (docs/design.md). Only `y`, `yes` and `ja` allow. Everything else declines
 * and is sent, which nobody means who writes "ok".
 */
const BEGINNINGS: ReadonlySet<string> = new Set(
  (
    "y yes yep yeah ok okay sure fine go ja jo jep klar gern " +
    "allow approve approved alright passt mach genau 👍"
  ).split(" "),
);
export const YES: ReadonlySet<string> = new Set(["y", "yes", "ja"]);
export const NO: ReadonlySet<string> = new Set(["n", "no", "nein"]);
/** The same key once more is somebody who thinks that the first one did nothing. */
export const once = (text: string) => text.trim().replace(/^(\p{L})\1+$/iu, "$1");

/** Nothing but an answer to what was asked when it was typed: a key of its list, or a yes or no in words. */
export function isShortAnswer(text: string): boolean {
  const word = once(text).toLowerCase();
  return /^(?:\p{L}|\d{1,2})$/u.test(word) || NO.has(word) || soundsLikeYes(word);
}

/** Longer ones say what to do instead. */
const MOST_WORDS = 4;

export function soundsLikeYes(text: string): boolean {
  const words = text
    .toLowerCase()
    .replace(/👍\p{Emoji_Modifier}?/gu, " 👍 ")
    .split(/[\s.,;:!?]+/u)
    .filter(Boolean);
  return words.length > 0 && words.length <= MOST_WORDS && BEGINNINGS.has(words[0]!);
}
