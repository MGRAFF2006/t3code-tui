/** Where the person wants it, what a turn changed opens beside the conversation when the turn ends. */
import type { RunId } from "@t3tools/contracts/baseSchemas";
import { openTurnBeside } from "../diff/open.ts";
import { turnsOf } from "../diff/sources.ts";
import type { Desk } from "./types.ts";

/** Call it after each change of the thread, once the thread is known. */
export function createTurnChanges(desk: Desk, isAtEnd: () => boolean): () => void {
  const { app, handle, ref, box } = desk;
  /** The last turn with changes that was looked at. undefined: none yet, so what is there is old. */
  let last: RunId | null | undefined;
  return () => {
    const thread = handle.get();
    const newest = turnsOf(thread).at(-1)?.runId ?? null;
    if (last === undefined) last = newest;
    if (newest === last || newest === null || thread.running) return;
    last = newest;
    // Never while somebody writes or reads further up, and what they left alone does not come later.
    const isFree = app.isFree() && box.isEmpty() && box.mode() === null && isAtEnd();
    if (app.settings().turnChanges === "beside" && isFree) openTurnBeside(app, ref, newest);
  };
}
