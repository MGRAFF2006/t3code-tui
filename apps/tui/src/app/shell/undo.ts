/** What Ctrl+Z takes back, the last thing first, and only where it was done. */
import type { Result } from "../../client/types.ts";
import type { Page } from "../types.ts";

const KEPT = 20;

export interface Step {
  readonly run: () => Promise<Result>;
  /** The key of the thread it is about. Such a step can be taken back in the list and in every conversation. */
  readonly about: string | undefined;
  /** `Settle` */
  readonly undoes: string | undefined;
  /** What is said once it is taken back, where that is not all as it was. */
  readonly undone?: string | undefined;
  /** What was said when it was done. */
  readonly said: string | null;
  readonly page: {
    readonly key: string;
    readonly title: string;
    readonly isFile: boolean;
    /** What was changed there is changed from many places, so it is taken back from everywhere, while it is the last. */
    readonly isSetting: boolean;
  };
  /** Counts how often somebody went to another page, so that it shows whether they stayed. */
  readonly visit: number;
}

export interface Undo {
  readonly push: (step: Step) => void;
  /** Names the last step by what is said about it. */
  readonly name: (said: string) => void;
  /** Something was done that cannot be taken back. A setting from before is taken back from everywhere, so not any more. */
  readonly end: () => void;
  readonly next: (page: Page) => Step | null;
  readonly remove: (step: Step) => void;
}

/** What is said offers `^Z` in words, and the key does what stands there. Only here it is known how that is written. */
export const offersUndo = (said: string): boolean => said.includes("^Z");
export const withoutOffer = (said: string): string => said.replace(/\s*\^Z.*$/u, "");

const isIn = (page: Page, place: string) => page.places().includes(place);

export const pageOf = (page: Page): Step["page"] => ({
  key: isIn(page, "list") ? "list" : page.key,
  title: page.title().text,
  isFile: isIn(page, "file"),
  isSetting: isIn(page, "settings"),
});

export function createUndo(): Undo {
  let steps: ReadonlyArray<Step> = [];
  return {
    push: (step) => {
      steps = [...steps.slice(1 - KEPT), step];
    },
    name: (said) => {
      const last = steps.at(-1);
      if (last && last.said === null) steps = [...steps.slice(0, -1), { ...last, said }];
    },
    end: () => {
      steps = steps.filter((step) => !step.page.isSetting);
    },
    next: (page) => {
      const { key } = pageOf(page);
      const last = steps.at(-1);
      if (last?.page.isSetting) return last;
      const takesThreads = key === "list" || isIn(page, "conversation");
      return (
        steps.findLast((step) =>
          step.about !== undefined || step.page.key === "list"
            ? takesThreads
            : step.page.key === key,
        ) ?? null
      );
    },
    remove: (step) => {
      steps = steps.filter((each) => each !== step);
    },
  };
}

/** `Settle of “Refactor the alert rules” undone.` What was said is quoted, or it would read as if it were so now. */
export function undoneWords(
  { undoes, undone, said, page, about }: Step,
  thread: string | null,
): string {
  if (undone !== undefined) return undone;
  const what = withoutOffer(said ?? "").replace(/\.$/u, "");
  if (undoes !== undefined)
    return thread === null ? `${undoes} undone.` : `${undoes} of “${thread}” undone.`;
  if (what === "") return thread === null ? "Undone." : `Undone for “${thread}”.`;
  if (thread !== null) return `Took back “${what}” for “${thread}”.`;
  return about === undefined && page.key !== "list"
    ? `Took back “${what}” in ${page.title}.`
    : `Took back “${what}”.`;
}
