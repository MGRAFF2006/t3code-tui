/**
 * What was open above a piece of a file, such as the comment that a hunk of a patch begins in. Told from what closes
 * further down, because nothing else of the file is there.
 */
import { type CodeState, highlight, type Language, languageNamed } from "./code.ts";

/** ` * and goes on` */
const STAR = /^\s*\*(?:\s|\/|$)/;

/** Something of the language that can go on over lines stands in the text. */
const carries = ({ block, long }: Language, text: string) =>
  (block !== null && (text.includes(block[0]) || text.includes(block[1]))) ||
  long.some((quote) => text.includes(quote));

/** What is open behind a line. Most lines have nothing to do with it and are not read for it. */
export function stateAfter(text: string, name: string, state: CodeState | null): CodeState | null {
  const language = languageNamed(name);
  if (language === undefined) return null;
  if (state === null ? !carries(language, text) : !text.includes(state.until)) return state;
  return highlight(text, name, state).state;
}

/** The line ends a comment that began before it. A pattern or a glob in quotes does not. */
function closesComment(text: string, [start, end]: readonly [string, string]): boolean {
  const at = text.indexOf(end);
  const from = text.indexOf(start);
  if (at < 0 || (from >= 0 && from < at)) return false;
  const before = text.slice(0, at);
  if (before.trim() === "" || (end === "*/" && STAR.test(text))) return true;
  return end !== "]]" && !/["'`/=(]/.test(before) && text.slice(at + end.length).trim() === "";
}

/** A long quote that nothing on its line closes either begins a string or ends one from above. */
function sideOfQuote(text: string, quote: string, previous: string): "begins" | "ends" | null {
  const at = text.lastIndexOf(quote);
  const before = text.slice(0, at).replace(/(?<=^|\W)[a-zA-Z]{1,2}$/, "");
  const behind = text.slice(at + quote.length);
  const ends = /^\s*[;,)\]}.]/.test(behind);
  // After a sign that wants a value, or right behind the name of a tag: `= sql```.
  const begins =
    /(?:[=([{,:?&|+>]|\b(?:return|yield|case))\s*$/.test(before) ||
    /(?:[=([{,:?>]|\breturn)\s*[\w$.]+$/.test(before);
  if (ends !== begins) return ends ? "ends" : "begins";
  if (ends || before.trim() !== "") return null;
  return behind.trim() !== "" || /[:=(,]\s*$/.test(previous) ? "begins" : null;
}

/** What is open before the first of the lines. undefined: it cannot be told, and any colour could be wrong. */
export function openAbove(lines: Iterable<string>, name: string): CodeState | null | undefined {
  const language = languageNamed(name);
  if (language === undefined || (language.block === null && language.long.length === 0))
    return null;
  const { block } = language;
  const comment = block && ({ until: block[1], ink: "comment" } as const);
  let previous = "";
  let onlyStars = block?.[0] === "/*";
  for (const text of lines) {
    if (text.trim() === "") continue;
    if (carries(language, text)) {
      if (block !== null && closesComment(text, block)) return comment;
      const { state } = highlight(text, name);
      if (state?.ink === "comment") return null;
      if (state !== null) {
        const side = sideOfQuote(text, state.until, previous);
        return side === null ? undefined : side === "ends" ? state : null;
      }
    }
    onlyStars &&= STAR.test(text);
    previous = text;
  }
  return onlyStars && previous !== "" ? comment : null;
}
