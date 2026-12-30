/** Words that were spoken, on their way into a line or a draft. */
import type { LineState } from "../../ui/blocks/line.ts";
import { fromText } from "../../ui/editor/document.ts";
import { insert } from "../../ui/editor/paste.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";

const after = (before: string) => (before === "" || /\s$/u.test(before) ? "" : " ");

/** At the cursor, set off from what stands before and behind it. */
export const withSpoken = (line: LineState, text: string): LineState => {
  const { document, caret } = line;
  const behind = document.text.slice(caret.at);
  return insert(
    line,
    fromText(
      `${after(document.text.slice(0, caret.at))}${text}${behind === "" || /^\s/u.test(behind) ? "" : " "}`,
    ),
  );
};

/** For a page that was left meanwhile. */
export function toDraft(app: App, ref: ThreadRef, text: string): void {
  const { draft, close } = app.client.open(ref);
  const before = draft.get().trimEnd();
  draft.set(`${before}${after(before)}${text}`);
  close();
  app.say(`What you said is in your next message to “${app.rowOf(ref)?.title ?? "its thread"}”.`);
}
