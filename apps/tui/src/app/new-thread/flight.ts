/**
 * A message that starts a thread and is on its way. Its text has left the box, and what is typed meanwhile is not part
 * of it. Both stay on the disk until it is known what came of it, so that neither a failure nor a quit loses a word.
 */
import type { ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";
import { type Begun, keepBegun, readBegun } from "./kept.ts";

const NAME = "starting-thread";

export interface Flight {
  /** The choices, with the text that was sent. */
  readonly begun: Begun;
  /** What was typed since. */
  readonly typed: () => string;
}
const flights = new WeakMap<App["client"], Flight>();

export const flightOf = (app: App): Flight | null => flights.get(app.client) ?? null;

export function keepFlight(app: App, flight: Flight): void {
  flights.set(app.client, flight);
  const { begun, typed } = flight;
  const problem = app.kept.write(NAME, JSON.stringify({ begun, typed: typed() }));
  if (problem !== null) app.fail(problem);
}
export function endFlight(app: App): void {
  flights.delete(app.client);
  app.kept.write(NAME, null);
}

/** One below the other, without an empty line for a part that is not there. */
export const together = (...parts: ReadonlyArray<string>): string =>
  parts.filter((part) => part !== "").join("\n");

const waitingFor = (app: App, begun: Begun): Begun | undefined =>
  readBegun(app).find(
    ({ environmentId, projectId }) =>
      environmentId === begun.environmentId && projectId === begun.projectId,
  );

/** Several models hold for one message: each of them costs, so they are chosen anew for the next one. */
export const onlyFirst = (begun: Begun): Begun =>
  begun.several.length > 1 ? { ...begun, model: begun.several[0]!, several: [] } : begun;

/** Puts a text before whatever waits for the next thread in the same project. */
export function putBack(app: App, begun: Begun, text: string): void {
  if (text.trim() === "") return;
  keepBegun(app, { ...begun, text: together(text, waitingFor(app, begun)?.text ?? "") });
}

/** What was typed for a thread stands in its box when it opens. */
export function handOver(app: App, ref: ThreadRef, text: string): void {
  if (text === "") return;
  const handle = app.client.open(ref);
  handle.draft.set(together(handle.draft.get(), text));
  handle.close();
}

/**
 * After a quit in the middle of a start. The client takes the draft away in the same step in which it stores the
 * message, so as long as the draft is there the message never left.
 */
export function recoverFlight(app: App): void {
  if (flightOf(app)) return;
  const kept = app.kept.read(NAME);
  if (kept === null) return;
  app.kept.write(NAME, null);
  try {
    // Only this file writes it, in one step.
    const { begun, typed } = JSON.parse(kept) as { readonly begun: Begun; readonly typed: string };
    const draft = app.client.newDraft(begun.environmentId, begun.projectId);
    const isHere = draft.get().trim() === begun.text.trim();
    // It may have ended after the text was back on the page and before this file was gone.
    const there = waitingFor(app, begun)?.text ?? "";
    const missing = [isHere ? begun.text : "", typed].filter((part) => !there.includes(part));
    putBack(app, isHere ? begun : onlyFirst(begun), together(...missing));
  } catch {
    // A damaged file has nothing to bring back.
  }
}
