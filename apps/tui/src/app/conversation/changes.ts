/** The files behind "Changed 2 files", listed in place. The page for diffs shows what is in them. */
import type { Diff, DiffFile } from "../../client/areas/diffs/types.ts";
import type { T3Client, ThreadRef } from "../../client/types.ts";
import type { EntryOf } from "./arrange.ts";
import type { DiffFiles } from "./types.ts";

type Entry = EntryOf<"changes">;

export interface Changes {
  readonly toggle: (entry: Entry) => void;
  /** null while closed. */
  readonly filesOf: (entry: Entry) => DiffFiles | null;
  readonly version: () => number;
  readonly close: () => void;
}

const VERBS: Readonly<Record<DiffFile["change"], string>> = {
  added: "Created",
  changed: "Edited",
  deleted: "Deleted",
  renamed: "Moved",
};

export function createChanges(client: T3Client, ref: ThreadRef, changed: () => void): Changes {
  const open = new Map<string, { readonly diff: Diff; readonly stop: () => void }>();
  let version = 0;
  const touch = () => {
    version += 1;
    changed();
  };
  const close = (key: string) => {
    const known = open.get(key);
    known?.stop();
    known?.diff.close();
    open.delete(key);
  };
  return {
    version: () => version,
    toggle: ({ key, runId }) => {
      if (open.has(key)) close(key);
      else {
        const diff = client.diff(ref, { kind: "turn", runId });
        open.set(key, { diff, stop: diff.subscribe(touch) });
      }
      touch();
    },
    filesOf: ({ key }) => {
      const known = open.get(key);
      if (known === undefined) return null;
      const { files, loading, problem } = known.diff.get();
      if (problem !== null) return problem;
      if (files.length === 0) return loading ? "Loading" : "The files are not known any more.";
      return files.map((file) => ({
        verb: VERBS[file.change],
        path: file.path,
        additions: file.additions,
        deletions: file.deletions,
      }));
    },
    close: () => {
      for (const key of open.keys()) close(key);
    },
  };
}
