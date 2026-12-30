/** Whether somebody is still where they were when something was asked, for what opens, closes or marks after an answer. */
import type { ThreadRef } from "../../client/types.ts";
import { lineText } from "../../ui/blocks/line.ts";
import type { Page } from "../types.ts";

export function createHere(at: {
  readonly page: () => Page;
  /** Those that are open, the top one last. */
  readonly sheets: () => ReadonlyArray<unknown>;
  /** Another number after each change of the page. */
  readonly visit: () => number;
  /** Another number after each key, click or paste. */
  readonly uses: () => number;
  readonly keyOf: (ref: ThreadRef) => string;
  readonly quietly: (text: string) => void;
}) {
  const about = () => {
    const ref = at.page().thread?.();
    const line = at.page().line?.()?.state;
    return { thread: ref ? at.keyOf(ref) : null, text: line && lineText(line) };
  };
  return () => {
    const [visit, sheets, uses, was] = [at.visit(), at.sheets(), at.uses(), about()];
    return (missed?: string): boolean => {
      const now = about();
      const isHere =
        at.visit() === visit &&
        // The one it was asked in closes after it was asked.
        at
          .sheets()
          .slice(-1)
          .every((sheet) => sheets.includes(sheet)) &&
        // The bar can move by itself when a row leaves. After a key it is somebody's own. Where the marked thing is no
        // thread, nobody here knows what it is, so every key counts.
        (at.uses() === uses ||
          (was.thread !== null && now.thread === was.thread && now.text === was.text));
      if (!isHere && missed !== undefined) at.quietly(missed);
      return isHere;
    };
  };
}
