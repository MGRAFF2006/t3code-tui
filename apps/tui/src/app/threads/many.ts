/** One action for all ticked threads, or for the one it is about. */
import type { Result, ThreadRow } from "../../client/types.ts";
import { count } from "../format.ts";
import type { App } from "../types.ts";
import type { ThreadList } from "./page.ts";

const listOf = (app: App): ThreadList | null =>
  app.page().places().includes("list") ? (app.page() as ThreadList) : null;

/** Ticked rows, or nothing while none is. */
export const ticked = (app: App): ReadonlyArray<ThreadRow> => listOf(app)?.ticked() ?? [];

/** What can be said about all of them: `false` and reasons only when none of them can. */
export function anyCan(app: App, can: (row: ThreadRow) => boolean | string): boolean | string {
  const rows = ticked(app);
  if (rows.length === 0) {
    const row = app.target();
    return row === null ? false : can(row);
  }
  const all = rows.map(can);
  return all.includes(true) ? true : (all.find((each) => typeof each === "string") ?? false);
}

/** Does it with each that can, says how many, and undoes all of it in one step. */
export async function withAll(
  app: App,
  rows: ReadonlyArray<ThreadRow>,
  input: {
    readonly can: (row: ThreadRow) => boolean | string;
    readonly run: (row: ThreadRow) => Promise<Result>;
    readonly undo?: (row: ThreadRow) => Promise<Result>;
    /** `settled`. */
    readonly words: string;
    /** What `^Z` cannot bring back. */
    readonly loses?: string | undefined;
  },
): Promise<void> {
  const { can, run, undo, words, loses } = input;
  const able = rows.filter((row) => can(row) === true);
  const results = await app.busy(
    count(able.length, "thread"),
    Promise.all(able.map(async (row) => ({ row, result: await run(row) }))),
  );
  const done = results.filter(({ result }) => result.ok).map(({ row }) => row);
  // What did not work stays ticked, so that it can be tried again.
  listOf(app)?.untick(done);
  if (undo && done.length > 0)
    app.undo.push(
      async () => {
        const undone = await Promise.all(done.map(undo));
        return undone.find(({ ok }) => !ok) ?? { ok: true };
      },
      undefined,
      loses &&
        `${done.length === 1 ? "The thread is" : `${done.length} threads are`} back, ${loses}.`,
    );
  const failed = results.find(({ result }) => !result.ok);
  const refused = rows.find((row) => can(row) !== true);
  const reason =
    failed && !failed.result.ok
      ? `${failed.row.title}: ${failed.result.message}`
      : refused
        ? `${refused.title}: ${String(can(refused) || "This is not possible there.")}`
        : null;
  const what = `${done.length === rows.length ? "" : `${done.length} of `}${count(rows.length, "thread")} ${words}`;
  if (reason !== null) app.fail(`${what}. ${reason}`);
  else if (!undo) app.say(`${what}.`);
  else app.say(loses ? `${what}. ^Z brings them back ${loses}` : `${what}. ^Z undoes`);
}
