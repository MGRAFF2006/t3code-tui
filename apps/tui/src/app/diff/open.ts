import type { DiffSource } from "../../client/areas/diffs/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";
import { keptPlace } from "./kept.ts";
import { createDiffPage, type DiffPage } from "./page.ts";
import { sameSource } from "./sources.ts";

/** Opens the changes of a thread over the page that is open. Without a source: where somebody was before, or the last turn. */
export function openDiff(app: App, ref: ThreadRef, source: DiffSource | null = null): DiffPage {
  const kept = keptPlace(app, ref);
  const back = kept && (source === null || sameSource(kept.source, source)) ? kept : null;
  const page = createDiffPage(app, ref, source, back);
  app.push(page);
  return page;
}
