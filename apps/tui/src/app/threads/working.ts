/** Which threads stand in "Working", a part of the list as in T3's own apps, and in which order the others stand above it. */
import type { Overview, ThreadRow } from "../../client/types.ts";
import type { Look } from "./rows.ts";
import { stateOf } from "./state.ts";
import { isAway } from "./steady.ts";

export const WORKING = "fold:working";
export const PINNED = "fold:pinned";
export const ACTIVE = "fold:active";
/** So long after the last key the rows stay where they are. */
export const HOLD_MS = 1_000;

const RUNS: ReadonlySet<ThreadRow["status"]> = new Set(["preparing", "working", "waiting"]);
/** Its agent works, also while only its subagents do. Not when it waits for the person, or when nobody knows any more. */
export const isWorking = (row: ThreadRow, overview: Overview): boolean =>
  row.shelf === "active" &&
  RUNS.has(row.status) &&
  !stateOf(row, overview).calls &&
  !isAway(overview, row);

/** The open threads in the order of the list. */
export interface Placed {
  readonly rest: ReadonlyArray<ThreadRow>;
  readonly working: ReadonlyArray<ThreadRow>;
  /** By one of their tags. */
  readonly hidden: ReadonlyArray<ThreadRow>;
}

/** `held`: how they stood before. What is known from there keeps its place, unless it was pinned, put away or taken back. */
export function place(overview: Overview, look: Look, held: Placed | null): Placed {
  // One that needs somebody is shown all the same.
  const isHidden = (row: ThreadRow) =>
    row.tags.some((tag) => look.hiddenTags.includes(tag)) && !stateOf(row, overview).calls;
  const open = overview.threads.filter(({ shelf }) => shelf === "active");
  const shown = open.filter((row) => !isHidden(row));
  // Pinned ones have an order of their own.
  const active =
    look.listOrder === "created"
      ? shown.toSorted((a, b) =>
          a.pinned || b.pinned ? Number(b.pinned) - Number(a.pinned) : b.createdAt - a.createdAt,
        )
      : shown;
  const before = new Map(
    held && [...held.rest, ...held.working].map(({ key }, index) => [key, index] as const),
  );
  const worked = new Set(held?.working.map(({ key }) => key));
  const natural = new Map(active.map(({ key }, index) => [key, index] as const));
  // Pinned threads and groups keep their own place while they work.
  const isApart = (row: ThreadRow) =>
    look.listParts === "working" &&
    !row.pinned &&
    row.group === null &&
    (before.has(row.key) ? worked.has(row.key) : isWorking(row, overview));
  const inPlace = (a: ThreadRow, b: ThreadRow) => {
    if (a.pinned !== b.pinned) return natural.get(a.key)! - natural.get(b.key)!;
    const [first, second] = [before.get(a.key), before.get(b.key)];
    return first !== undefined && second !== undefined ? first - second : 0;
  };
  const rest = active.filter((row) => !isApart(row));
  // The newest turn first. An answer that goes on moves none of them.
  const working = active
    .filter(isApart)
    .toSorted((a, b) => (b.runningSince ?? b.updatedAt) - (a.runningSince ?? a.updatedAt));
  return {
    rest: held === null ? rest : rest.toSorted(inPlace),
    working: held === null ? working : working.toSorted(inPlace),
    hidden: open.filter(isHidden),
  };
}
