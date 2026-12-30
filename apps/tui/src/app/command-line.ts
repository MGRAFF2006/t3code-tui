/** A command as one line, written as in a shell: spaces part the words, quotes keep them together. */
import { tokenizeCliArgs } from "@t3tools/shared/cliArgs";

const PLAIN = /^[\w@%+=:,./~^-]+$/u;

export const readWords = (line: string): ReadonlyArray<string> => tokenizeCliArgs(line.trim());

/** Why a line is no command yet. T3 takes a quote that never ends without a word. */
export function openQuote(line: string): string | null {
  let quote: string | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (char === "\\" && quote !== "'") index += 1;
    else if (quote === char) quote = null;
    else if (quote === null && (char === "'" || char === '"')) quote = char;
  }
  return quote === null ? null : `The ${quote} is never closed.`;
}

/** Read again it is the same words. */
export const writeWords = (words: ReadonlyArray<string>): string =>
  words
    .map((word) =>
      PLAIN.test(word)
        ? word
        : word.includes("'")
          ? `"${word.replace(/(["\\$`])/gu, "\\$1")}"`
          : `'${word}'`,
    )
    .join(" ");
