/** The open terminals of threads that are put away: T3 closes them at once and drops their text (docs/upstream.md). */
import type { ThreadRow } from "../../client/types.ts";
import { count } from "../format.ts";
import { terminalsOf, typedAt } from "../terminal/known.ts";
import type { App } from "../types.ts";

/** T3 lists the processes only so often, on a busy machine once a minute. */
const LATE_MS = 90_000;

const MOST_NAMED = 3;

const listed = (names: ReadonlyArray<string>): string => {
  const shown = names.slice(0, MOST_NAMED).map((name) => `“${name}”`);
  if (names.length > MOST_NAMED) return `${shown.join(", ")} and ${names.length - MOST_NAMED} more`;
  return shown.length < 2 ? shown.join("") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
};

/** Sentences that name what would be closed. null: no terminal is open there. */
export function whatIsOpen(app: App, rows: ReadonlyArray<ThreadRow>): string | null {
  const shells = rows.flatMap(({ ref }) => terminalsOf(app, ref));
  const where = rows.length === 1 ? "this thread" : "these threads";
  const running = shells.filter((shell) => shell.running).map(({ label }) => label);
  const idle = shells.filter((shell) => !shell.running).map(({ label }) => label);
  if (running.length > 0) {
    const several = running.length > 1;
    const more =
      idle.length === 0
        ? ""
        : ` ${count(idle.length, "other terminal")} ${idle.length > 1 ? "are" : "is"} open there.`;
    return `${listed(running)} ${several ? "run in terminals" : "runs in a terminal"} of ${where}.${more}`;
  }
  if (idle.length > 0)
    return `${idle.length > 1 ? "The terminals" : "The terminal"} ${listed(idle)} of ${where} ${idle.length > 1 ? "are" : "is"} open. T3 sees nothing running there, but it can be a minute late.`;
  const now = app.clock.now();
  return rows.some(({ ref }) => now - typedAt(app, ref) < LATE_MS)
    ? `A terminal of ${where} was used just now, and T3 can be a minute late to say that something runs in it.`
    : null;
}
