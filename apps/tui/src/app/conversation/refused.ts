/** What was declined from this page, with the words for it. T3 only tells once a turn is open, and never the words. */
import type { Entry } from "../../client/types.ts";
import type { Approval } from "./request-types.ts";
import { FAILED } from "./words.ts";

interface Refusal {
  readonly detail: string;
  readonly words: string;
  readonly runId: Entry["runId"];
  readonly at: number;
}

export interface Refused {
  /** `at`: when it was asked, which tells the calls it belongs to. */
  readonly add: (request: Approval, words: string, at: number) => void;
  /** null when it was not declined here. */
  readonly wordsFor: (runId: Entry["runId"], label: string) => string | null;
  /** How many between these moments of a turn, or in all of it. */
  readonly count: (runId: Entry["runId"], from?: number, to?: number | null) => number;
  readonly version: () => number;
}

/**
 * Codex names the shell around a command and the folder it runs in, but only while it asks. T3 writes the first letter
 * of a closed group large, whatever it is.
 */
const plain = (text: string) =>
  text
    .replace(/\s+/gu, " ")
    .replace(/^(?:\/\S*\/)?(?:ba|z|da)?sh -l?c /u, "")
    .replace(/ cwd \/\S*$/u, "")
    .replace(/["'\\]/gu, "")
    .replace(/…$/u, "")
    .trim()
    .replace(/^\p{Lu}/u, (letter) => letter.toLowerCase());
const isPath = (text: string) => /^\S+$/u.test(text);
/** A command is cut where it stands in a row, so its beginning has to do. A file is named from the project or in full. */
export const isSameCall = (one: string, other: string) => {
  const [a, b] = [plain(one), plain(other)];
  if (a === "" || b === "") return false;
  if (isPath(a) && isPath(b) && (a.endsWith(`/${b}`) || b.endsWith(`/${a}`))) return true;
  return a.startsWith(b) || b.startsWith(a);
};

/** Both clocks are close, but not the same. */
const SLACK_MS = 2_000;

export function createRefused(turn: () => Entry["runId"]): Refused {
  const all: Array<Refusal> = [];
  return {
    add: ({ detail }, words, at) =>
      void all.push({ detail: detail ?? "", words, runId: turn(), at }),
    wordsFor: (runId, label) => {
      // A change that was declined comes back as `Failed to edit src/math.ts`.
      const what = FAILED.exec(label)?.[2] ?? label;
      return (
        all.findLast((each) => each.runId === runId && isSameCall(each.detail, what))?.words ?? null
      );
    },
    count: (runId, from = 0, to = null) =>
      all.filter(
        (each) =>
          each.runId === runId &&
          each.at >= from - SLACK_MS &&
          each.at <= (to ?? Infinity) + SLACK_MS,
      ).length,
    version: () => all.length,
  };
}
