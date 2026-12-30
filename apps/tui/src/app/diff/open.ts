import type { DiffSource } from "../../client/areas/diffs/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";
import { createDiffPage, type DiffPage } from "./page.ts";

/** Opens the changes of a thread over the page that is open. Without a source: those of its last turn. */
export function openDiff(app: App, ref: ThreadRef, source: DiffSource | null = null): DiffPage {
  const page = createDiffPage(app, ref, source);
  app.push(page);
  return page;
}
