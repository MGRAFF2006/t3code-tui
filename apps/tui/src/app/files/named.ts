/** The files that a marked part of a conversation names. T3's rules for that come after the first screen. */
import type { Entry } from "../../client/types.ts";
import { callOf, wordsOf } from "../conversation/words.ts";
import type { FileReference } from "./references.ts";

let read: ((text: string) => ReadonlyArray<FileReference>) | null = null;
export async function loadReferences(): Promise<void> {
  read = (await import("./references.ts")).filesNamed;
}

const NOTHING: ReadonlyArray<FileReference> = [];
/** Asked for in every frame while the bar stands on the same entry. */
let last: { readonly text: string; readonly files: ReadonlyArray<FileReference> } | null = null;

export function filesIn(entry: Entry): ReadonlyArray<FileReference> {
  if (entry.kind === "tool") {
    if (entry.action !== "read" && entry.action !== "edit") return NOTHING;
    const { what, isPath } = callOf(entry, null);
    // One sentence of T3 can name several files, `a.ts and 2 more`. That is no path.
    return isPath && !/\s(?:and|\+)\s/u.test(what) ? [{ path: what, line: null }] : NOTHING;
  }
  if (entry.kind !== "message" && entry.kind !== "notice" && entry.kind !== "error") return NOTHING;
  const text = wordsOf(entry);
  if (read === null) return NOTHING;
  if (last?.text !== text) last = { text, files: read(text) };
  return last.files;
}
