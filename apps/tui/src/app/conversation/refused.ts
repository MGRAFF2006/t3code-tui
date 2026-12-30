/** What was declined from this page, with the words for it. T3 only tells once a turn is open, and never the words. */
import type { Entry } from "../../client/types.ts";
import type { Approval } from "./request.ts";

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
  /** What a group really did, once its calls were seen. T3 counts those that never ran too. */
  readonly summary: (group: string) => string | undefined;
  readonly learn: (group: string, words: string) => void;
  readonly version: () => number;
}

/** Codex names the shell around a command and the folder it runs in, but only while it asks. */
const plain = (text: string) =>
  text
    .replace(/\s+/gu, " ")
    .replace(/^(?:\/\S*\/)?(?:ba|z|da)?sh -l?c /u, "")
    .replace(/ cwd \/\S*$/u, "")
    .replace(/["'\\]/gu, "")
    .replace(/…$/u, "")
    .trim();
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
  const summaries = new Map<string, string>();
  return {
    add: ({ detail }, words, at) =>
      void all.push({ detail: detail ?? "", words, runId: turn(), at }),
    wordsFor: (runId, label) =>
      all.findLast((each) => each.runId === runId && isSameCall(each.detail, label))?.words ?? null,
    count: (runId, from = 0, to = null) =>
      all.filter(
        (each) =>
          each.runId === runId &&
          each.at >= from - SLACK_MS &&
          each.at <= (to ?? Infinity) + SLACK_MS,
      ).length,
    summary: (group) => summaries.get(group),
    learn: (group, words) => void summaries.set(group, words),
    version: () => all.length,
  };
}
