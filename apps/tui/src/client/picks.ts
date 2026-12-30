/**
 * The model of another provider that somebody chose for a thread. T3 only takes it with the next message, so until then
 * it stays here like the text beside it: when the thread is left, after a restart, and for every window of this person.
 */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { threadDraft } from "./drafts.ts";
import { eventually, type Store } from "./store.ts";
import type { Signal, ThreadRef } from "./types.ts";

export interface Picks {
  readonly get: (ref: ThreadRef) => ModelSelection | null;
  readonly set: (ref: ThreadRef, selection: ModelSelection | null) => void;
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
      const selection = stored(keyOf(ref));
      return selection === null ? null : (JSON.parse(selection) as ModelSelection);
    },
    set: (ref, selection) => put(keyOf(ref), selection && JSON.stringify(selection)),
    forget: (environmentId) => {
      const start = `${environmentId}:`;
      forget.run(start.length, start);
      store.changed();
    },
    revision,
  };
}
