/** Where somebody was in the changes of a thread, for when they come back from its conversation. */
import type { DiffSource } from "../../client/areas/diffs/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { DiffItem } from "../../ui/text/diff.ts";
import type { App } from "../types.ts";

export interface KeptPlace {
  readonly source: DiffSource;
  /** The last turn at that time. After another one its changes are what somebody comes for. */
  readonly lastRun: string | null;
  readonly only: string | null;
  readonly file: string;
  /** The line itself, because more or fewer lines around it can be open next time. */
  readonly line: Pick<DiffItem, "kind" | "before" | "after"> | null;
  /** Rows between the top of the page and the bar. */
  readonly above: number;
}

const all = new WeakMap<App["client"], Map<string, KeptPlace>>();
const keyOf = ({ environmentId, threadId }: ThreadRef) => `${environmentId}:${threadId}`;

export const keptPlace = (app: App, ref: ThreadRef): KeptPlace | null =>
  all.get(app.client)?.get(keyOf(ref)) ?? null;

export function keepPlace(app: App, ref: ThreadRef, place: KeptPlace): void {
  const known = all.get(app.client) ?? new Map<string, KeptPlace>();
  all.set(app.client, known);
  known.set(keyOf(ref), place);
}

/** The line, or the one nearest to it in the same file. */
export function itemOf(items: ReadonlyArray<DiffItem>, line: KeptPlace["line"]): number | null {
  if (line === null) return null;
  const same = items.findIndex(
    (item) => item.kind === line.kind && item.before === line.before && item.after === line.after,
  );
  if (same >= 0) return same;
  const wanted = line.after ?? line.before ?? 0;
  let best: number | null = null;
  let distance = Infinity;
  items.forEach((item, index) => {
    const at = item.after ?? item.before;
    if (at === null || Math.abs(at - wanted) >= distance) return;
    best = index;
    distance = Math.abs(at - wanted);
  });
  return best;
}
