import { type Drafts, lineDraft } from "../../drafts.ts";
import { keep } from "../../signal.ts";
import type { HalfLine, LineArea } from "./types.ts";

export const createLines = (
  drafts: Pick<Drafts, "open" | "beginning" | "takeTexts" | "changes">,
): LineArea => ({
  lineDraft: (environmentId, name) => drafts.open(lineDraft(environmentId, name)),
  takeLines: (environmentId, name) => drafts.takeTexts(lineDraft(environmentId, name)),
  lineDrafts: (environmentId, start) => {
    const before = lineDraft(environmentId, "").length;
    let at = -1;
    let lines: ReadonlyArray<HalfLine> = [];
    return {
      get: () => {
        const now = drafts.changes.get();
        if (now !== at)
          lines = keep(
            lines,
            drafts
              .beginning(lineDraft(environmentId, start))
              .map(({ key, text }) => ({ name: key.slice(before), text }))
              .toSorted((one, other) => (one.name < other.name ? -1 : 1)),
          );
        at = now;
        return lines;
      },
      subscribe: drafts.changes.subscribe,
    };
  },
});
