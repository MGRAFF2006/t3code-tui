/**
 * The model that somebody chose for a thread, on disk like the text beside it: when the thread is left, after a restart,
 * and for every window of this person. `chosen-model.ts` says what it means and when it goes.
 */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { threadDraft } from "./drafts.ts";
import { eventually, type Store } from "./store.ts";
import type { Signal, ThreadRef } from "./types.ts";

export interface Pick {
  readonly selection: ModelSelection;
  /** A message has taken it along. */
  readonly taken: boolean;
}

export interface Picks {
  readonly get: (ref: ThreadRef) => Pick | null;
  readonly set: (ref: ThreadRef, pick: Pick | null) => void;
  readonly forget: (environmentId: string) => void;
  /** Counts up when this or another window chose something. */
  readonly revision: Signal<number>;
}

const keyOf = ({ environmentId, threadId }: ThreadRef) => threadDraft(environmentId, threadId);

export function createPicks(store: Store): Picks {
  const { database, revision } = store;
  const read = database.prepare("SELECT selection FROM picks WHERE key = ?");
  const write = database.prepare(
    `INSERT INTO picks (key, selection) VALUES (?, ?)
     ON CONFLICT DO UPDATE SET selection = excluded.selection`,
  );
  const remove = database.prepare("DELETE FROM picks WHERE key = ?");
  const forget = database.prepare("DELETE FROM picks WHERE substr(key, 1, ?) = ?");
  /** What the disk has not taken yet. */
  const unsaved = new Map<string, string | null>();
  let known = new Map<string, string | null>();
  let knownAt = revision.get();
  const parsed = new Map<string, { readonly text: string; readonly pick: Pick }>();

  const stored = (key: string): string | null => {
    const waiting = unsaved.get(key);
    if (waiting !== undefined) return waiting;
    if (knownAt !== revision.get()) {
      known = new Map();
      knownAt = revision.get();
    }
    let now = known.get(key);
    if (now === undefined) {
      try {
        now = (read.get(key)?.selection as string | undefined) ?? null;
      } catch {
        // Another window holds the file. The next look reads it.
        return null;
      }
      known.set(key, now);
    }
    return now;
  };
  const put = (key: string, selection: string | null) => {
    if (stored(key) === selection) return;
    unsaved.set(key, selection);
    eventually(() => {
      if (unsaved.get(key) !== selection) return;
      if (selection === null) remove.run(key);
      else write.run(key, selection);
      unsaved.delete(key);
      store.changed();
    });
  };
  return {
    get: (ref) => {
      const key = keyOf(ref);
      const text = stored(key);
      if (text === null) return null;
      // The same choice stays the same object, so that nobody takes it for a change.
      const before = parsed.get(key);
      if (before?.text === text) return before.pick;
      const written = JSON.parse(text) as Pick | ModelSelection;
      // The first version that kept choices wrote only the model.
      const pick = "selection" in written ? written : { selection: written, taken: false };
      const same =
        before && JSON.stringify(before.pick.selection) === JSON.stringify(pick.selection);
      const kept = same ? { ...pick, selection: before.pick.selection } : pick;
      parsed.set(key, { text, pick: kept });
      return kept;
    },
    set: (ref, pick) => put(keyOf(ref), pick && JSON.stringify(pick)),
    forget: (environmentId) => {
      const start = `${environmentId}:`;
      forget.run(start.length, start);
      store.changed();
    },
    revision,
  };
}
