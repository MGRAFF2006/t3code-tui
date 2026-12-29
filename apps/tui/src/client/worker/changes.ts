/** Finds and applies the difference between two states, so that a long thread does not cross again for each new word. */
import { keep } from "../signal.ts";
import type { Change, ListChange } from "./protocol.ts";

interface Row {
  readonly key: string;
}
type State = Readonly<Record<string, unknown>>;

/** Lists whose rows have a `key`. Everything else crosses whole when it changed. */
const LISTS: ReadonlySet<string> = new Set(["entries", "threads"]);
const NONE: ReadonlyArray<Row> = [];

const rowsOf = (state: State | null, name: string) =>
  (state?.[name] as ReadonlyArray<Row> | undefined) ?? NONE;

/** The new part of a text, when that and the revision are all that changed. */
function growth(before: Row, after: Row): readonly [revision: number, text: string] | null {
  const a = before as unknown as State;
  const b = after as unknown as State;
  if (typeof a.text !== "string" || typeof b.text !== "string" || !b.text.startsWith(a.text))
    return null;
  for (const name in b) {
    if (name === "text" || name === "revision") continue;
    // A converted row brings new objects that say the same, such as its empty list of attachments.
    if (keep(a[name], b[name]) !== a[name]) return null;
  }
  return [b.revision as number, b.text.slice(a.text.length)];
}

function listChange(before: ReadonlyArray<Row>, after: ReadonlyArray<Row>): ListChange {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start]!.key === after[start]!.key) start += 1;
  let end = 0;
  while (
    end < shorter - start &&
    before[before.length - 1 - end]!.key === after[after.length - 1 - end]!.key
  )
    end += 1;
  const changed: Array<readonly [number, Row]> = [];
  const grown: Array<readonly [number, number, string]> = [];
  const compare = (from: number, to: number, shift: number) => {
    for (let index = from; index < to; index += 1) {
      const row = after[index]!;
      const old = before[index - shift]!;
      if (row === old) continue;
      const grew = growth(old, row);
      if (grew) grown.push([index, ...grew]);
      else changed.push([index, row]);
    }
  };
  compare(0, start, 0);
  compare(after.length - end, after.length, after.length - before.length);
  return {
    at: start,
    removed: before.length - start - end,
    rows: after.slice(start, after.length - end),
    changed,
    grown,
  };
}

/** Remembers what the other side has. */
export function createSending() {
  let sent: State | null = null;
  return (state: object): Change => {
    const next = state as State;
    const fields: Record<string, unknown> = {};
    const lists: Record<string, ListChange> = {};
    for (const name in next) {
      if (sent !== null && next[name] === sent[name]) continue;
      if (LISTS.has(name)) lists[name] = listChange(rowsOf(sent, name), rowsOf(next, name));
      else fields[name] = next[name];
    }
    const first = sent === null;
    sent = next;
    return { first, fields, lists };
  };
}

function changeList(before: ReadonlyArray<Row>, change: ListChange): ReadonlyArray<Row> {
  const rows = [...before];
  const old = new Map(
    before.slice(change.at, change.at + change.removed).map((row) => [row.key, row]),
  );
  rows.splice(
    change.at,
    change.removed,
    // A row that only moved stays the same object.
    ...(change.rows as ReadonlyArray<Row>).map((row) => keep(old.get(row.key), row)),
  );
  for (const [index, row] of change.changed) rows[index] = row as Row;
  for (const [index, revision, text] of change.grown) {
    const row = rows[index] as Row & { readonly text: string };
    rows[index] = { ...row, revision, text: row.text + text } as Row;
  }
  return rows;
}

/** The state after `change`, with every part that did not change as the object it was. */
export function applyChange<S extends object>(state: S, change: Change): S {
  const before = state as State;
  const next: Record<string, unknown> = { ...before };
  for (const name in change.fields) next[name] = keep(before[name], change.fields[name]);
  for (const name in change.lists) {
    const list = change.lists[name]!;
    const rows = rowsOf(before, name);
    next[name] = changeList(rows, change.first ? { ...list, at: 0, removed: rows.length } : list);
  }
  return next as S;
}
