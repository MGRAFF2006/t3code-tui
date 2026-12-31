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
