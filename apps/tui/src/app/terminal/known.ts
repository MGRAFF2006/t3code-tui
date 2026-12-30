/** The shells of a thread, which of them somebody was in last, and names for new ones. */
import { nextTerminalId } from "@t3tools/shared/terminalLabels";
import type { TerminalRow } from "../../client/areas/terminals/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";

const keyOf = (ref: ThreadRef) => `${ref.environmentId}:${ref.threadId}`;

const last = new WeakMap<App["client"], Map<string, string>>();
const lastOf = ({ client }: App) => {
  let known = last.get(client);
  if (known === undefined) last.set(client, (known = new Map()));
  return known;
};

const byNumber = new Intl.Collator("en", { numeric: true });

/** In the order they were started. */
export const terminalsOf = (app: App, ref: ThreadRef): ReadonlyArray<TerminalRow> =>
  app.client.terminals
    .get()
    .terminals.filter((row) => keyOf(row.ref) === keyOf(ref) && !row.ended)
    .toSorted((one, other) => byNumber.compare(one.id, other.id));

const idsOf = (app: App, ref: ThreadRef) =>
  app.client.terminals
    .get()
    .terminals.filter((row) => keyOf(row.ref) === keyOf(ref))
    .map((row) => row.id);

/**
 * A name nobody had before. After a restart the server does not list the shells that ended with it but still knows their
 * text, and a new shell of the same name would begin with that.
 */
export const newId = (app: App, ref: ThreadRef) =>
  // oxlint-disable-next-line effecttsgo/crypto-random-uuid -- no Effect in this layer
  nextTerminalId(idsOf(app, ref), crypto.randomUUID());

/**
 * Where somebody was last, else the one something happened in last. Without any it is the first one of the thread, with
 * the text it had if the server knew it before.
 */
export function lastId(app: App, ref: ThreadRef): string {
  const all = terminalsOf(app, ref);
  const remembered = lastOf(app).get(keyOf(ref));
  if (all.some((row) => row.id === remembered)) return remembered!;
  const newest = all.toSorted((one, other) => other.updatedAt - one.updatedAt)[0];
  return newest?.id ?? nextTerminalId([]);
}

export const remember = (app: App, ref: ThreadRef, id: string) =>
  void lastOf(app).set(keyOf(ref), id);

const typed = new WeakMap<App["client"], Map<string, number>>();
/** Somebody typed into a shell of this thread. T3's list of shells can lag behind, so this is known here first. */
export function noteTyping(app: App, ref: ThreadRef): void {
  const known = typed.get(app.client) ?? new Map<string, number>();
  typed.set(app.client, known.set(keyOf(ref), app.clock.now()));
}
/** The shell ended, and what was typed with it. */
export const noteEnd = (app: App, ref: ThreadRef): void =>
  void typed.get(app.client)?.delete(keyOf(ref));
export const typedAt = (app: App, ref: ThreadRef): number =>
  typed.get(app.client)?.get(keyOf(ref)) ?? -Infinity;
