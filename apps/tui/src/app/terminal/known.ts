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

export const newId = (app: App, ref: ThreadRef) =>
  nextTerminalId(
    app.client.terminals
      .get()
      .terminals.filter((row) => keyOf(row.ref) === keyOf(ref))
      .map((row) => row.id),
  );

/** Where somebody was last, else the one something happened in last, else a new one. */
export function lastId(app: App, ref: ThreadRef): string {
  const all = terminalsOf(app, ref);
  const remembered = lastOf(app).get(keyOf(ref));
  if (all.some((row) => row.id === remembered)) return remembered!;
  const newest = all.toSorted((one, other) => other.updatedAt - one.updatedAt)[0];
  return newest?.id ?? newId(app, ref);
}

export const remember = (app: App, ref: ThreadRef, id: string) =>
  void lastOf(app).set(keyOf(ref), id);
