/** What runs in the terminals of threads that are put away: T3 ends it at once and drops its text (docs/upstream.md). */
import type { ThreadRow } from "../../client/types.ts";
import { terminalsOf, typedAt } from "../terminal/known.ts";
import type { App } from "../types.ts";

/** T3 lists the processes only so often, on a busy machine once a minute. */
const LATE_MS = 90_000;

/** A sentence when something runs there or may run. null: nothing would be lost. */
export function whatRuns(app: App, rows: ReadonlyArray<ThreadRow>): string | null {
  const shells = rows.flatMap(({ ref }) => terminalsOf(app, ref));
  const names = shells.filter(({ running }) => running).map(({ label }) => `“${label}”`);
  const where = rows.length === 1 ? "this thread" : "these threads";
  if (names.length === 1) return `${names[0]} runs in a terminal of ${where}.`;
  if (names.length === 2) return `${names.join(" and ")} run in terminals of ${where}.`;
  if (names.length > 2) return `${names.length} commands run in terminals of ${where}.`;
  const now = app.clock.now();
  const used = [
    ...shells.map(({ updatedAt }) => updatedAt),
    ...rows.map(({ ref }) => typedAt(app, ref)),
  ];
  return used.some((at) => now - at < LATE_MS)
    ? `A terminal of ${where} was used just now, and T3 can be a minute late to say that something runs in it.`
    : null;
}
