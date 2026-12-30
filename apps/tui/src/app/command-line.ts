/** A command as one line, written as in a shell: spaces part the words, quotes keep them together. */
import { tokenizeCliArgs } from "@t3tools/shared/cliArgs";

const PLAIN = /^[\w@%+=:,./~^-]+$/u;

export const readWords = (line: string): ReadonlyArray<string> => tokenizeCliArgs(line.trim());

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
