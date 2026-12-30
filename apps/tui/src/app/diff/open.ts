import type { DiffSource } from "../../client/areas/diffs/types.ts";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";
import { keptPlace } from "./kept.ts";
import { createDiffPage, diffKey } from "./page.ts";
import { sameSource } from "./sources.ts";

/** Opens the changes of a thread over the page that is open. Without a source: where somebody was before, or the last turn. */
export function openDiff(app: App, ref: ThreadRef, source: DiffSource | null = null): void {
  if (source === null && app.toBeside(diffKey(ref))) return;
  const kept = keptPlace(app, ref);
  const back = kept && (source === null || sameSource(kept.source, source)) ? kept : null;
  app.push(createDiffPage(app, ref, source, back));
}

/** What a turn changed, beside its conversation, which keeps the keys. */
export const openTurnBeside = (app: App, ref: ThreadRef, runId: RunId): void =>
  app.pushBeside(diffKey(ref), () => createDiffPage(app, ref, { kind: "turn", runId }, null));
