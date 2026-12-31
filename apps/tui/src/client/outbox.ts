/**
 * Messages on disk from before they leave until the server answers. Every entry keeps one command id until the server
 * refuses it. The server answers a repeated id from its receipt, so a second attempt cannot send twice.
 *
 * All clients of this person share the entries. One claims an entry before it sends it, always the oldest of a thread,
 * so messages keep their order and a discarded one is never sent.
 */
import { createSignal } from "./signal.ts";
import { ownedByOther, type Store, transaction } from "./store.ts";
import type { Delivery, Signal } from "./types.ts";

export interface StoredAttachment {
  readonly id: string;
  readonly type: "image" | "file";
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
}

export interface StartPlan {
  readonly projectId: string;
  readonly title: string;
  readonly worktree: {
    readonly projectCwd: string;
    readonly baseBranch: string;
    readonly fromOrigin: boolean;
  } | null;
  /** Works where another thread already does. Left out: in the project's own folder. */
  readonly folder?: { readonly branch: string | null; readonly worktreePath: string | null };
}

export interface OutboxMessage {
  /** The message id. */
  readonly id: string;
  readonly environmentId: string;
  readonly threadId: string;
  readonly text: string;
  readonly delivery: Delivery;
  readonly modelSelection: unknown;
  readonly runtimeMode: string;
  readonly interactionMode: string;
  readonly createdAt: string;
  /** Copies in this client's own folder, uploaded when the message goes out. */
  readonly attachments: ReadonlyArray<StoredAttachment>;
  /** The plan this message tells the agent to carry out. */
  readonly sourcePlan: { readonly threadId: string; readonly planId: string } | null;
  /** The agent begins anew with it and sees nothing from before. Missing in entries of older versions. */
  readonly fresh?: boolean;
  /** Set when this message starts a thread. */
  readonly start: StartPlan | null;
}

export interface OutboxEntry extends OutboxMessage {
  readonly commandId: string;
  /** It may have reached the server. */
  readonly attempted: boolean;
  /** A running client sends it right now. */
  readonly claimed: boolean;
  /** The server refused it. */
  readonly problem: string | null;
}

export interface Outbox extends Signal<ReadonlyArray<OutboxEntry>> {
  /** Stores the message, and with it whatever `also` changes. Throws when the disk refuses. */
  readonly add: (message: OutboxMessage, commandId: string, also: () => void) => void;
  /** The oldest unsent entry of the thread, now this client's to send. `busy` while another running client sends it. */
  readonly claim: (environmentId: string, threadId: string) => OutboxEntry | "none" | "busy";
  /** Notes that the entry leaves now. false when it was discarded in the meantime, so it must not be sent. */
  readonly leaving: (id: string) => boolean;
  /** Gives a claim back after an attempt whose outcome is unknown. */
  readonly release: (id: string) => void;
  readonly refuse: (id: string, problem: string, nextCommandId: string) => void;
  readonly complete: (id: string) => void;
  /** Clears a refusal. Returns false when the entry is gone. */
  readonly retry: (id: string) => boolean;
  readonly discard: (id: string) => "discarded" | "gone" | "maybe sent";
  readonly forget: (environmentId: string) => void;
}

type Row = Record<string, unknown>;

const entryOf = (row: Row): OutboxEntry => ({
  ...(JSON.parse(String(row.message)) as OutboxMessage),
  commandId: String(row.command_id),
  attempted: row.attempted === 1,
  claimed: row.claimed_by !== null,
  problem: row.problem === null ? null : String(row.problem),
});

export function createOutbox(store: Store): Outbox {
  const { database, client } = store;
  const list = database.prepare("SELECT * FROM outbox ORDER BY position");
  const one = database.prepare("SELECT * FROM outbox WHERE id = ?");
  const oldest = database.prepare(
    "SELECT * FROM outbox WHERE environment_id = ? AND thread_id = ? AND problem IS NULL ORDER BY position LIMIT 1",
  );
  const remove = database.prepare("DELETE FROM outbox WHERE id = ?");
  const entries = createSignal<ReadonlyArray<OutboxEntry>>([]);
  const refresh = () => {
    const rows = list.all().map(entryOf);
    if (rows.length > 0 || entries.get().length > 0) entries.set(rows);
  };
  refresh();
  store.revision.subscribe(refresh);
  const change = <A>(work: () => A): A => {
    const value = transaction(database, work);
    store.changed();
    return value;
  };
  return {
    get: entries.get,
    subscribe: entries.subscribe,
    add: (message, commandId, also) =>
      change(() => {
        database
          .prepare(
            "INSERT INTO outbox (id, environment_id, thread_id, command_id, message) VALUES (?, ?, ?, ?, ?)",
          )
          .run(
            message.id,
            message.environmentId,
            message.threadId,
            commandId,
            JSON.stringify(message),
          );
        also();
      }),
    claim: (environmentId, threadId) =>
      change(() => {
        const row = oldest.get(environmentId, threadId) as Row | undefined;
        if (row === undefined) return "none";
        if (ownedByOther(store, row.claimed_by)) return "busy";
        if (row.claimed_by !== client)
          database
            .prepare("UPDATE outbox SET claimed_by = ? WHERE id = ?")
            .run(client, String(row.id));
        return entryOf(row);
      }),
    leaving: (id) =>
      change(
        () =>
          database
            .prepare("UPDATE outbox SET attempted = 1 WHERE id = ? AND claimed_by = ?")
            .run(id, client).changes === 1,
      ),
    release: (id) => {
      change(() => database.prepare("UPDATE outbox SET claimed_by = NULL WHERE id = ?").run(id));
    },
    refuse: (id, problem, nextCommandId) => {
      change(() =>
        database
          .prepare(
            "UPDATE outbox SET claimed_by = NULL, attempted = 0, problem = ?, command_id = ? WHERE id = ?",
          )
          .run(problem, nextCommandId, id),
      );
    },
    complete: (id) => {
      change(() => remove.run(id));
    },
    retry: (id) =>
      change(
        () =>
          database.prepare("UPDATE outbox SET problem = NULL WHERE id = ?").run(id).changes === 1,
      ),
    discard: (id) =>
      change(() => {
        const row = one.get(id) as Row | undefined;
        if (row === undefined) return "gone";
        if (row.attempted === 1 && row.problem === null) return "maybe sent";
        remove.run(id);
        return "discarded";
      }),
    forget: (environmentId) => {
      change(() =>
        database.prepare("DELETE FROM outbox WHERE environment_id = ?").run(environmentId),
      );
    },
  };
}

/** Messages that would have started a thread and were refused, for the interface, which holds the drafts. */
export function refusedStarts({ database }: Store) {
  const find = database.prepare(
    "SELECT * FROM outbox WHERE environment_id = ? AND thread_id = ? AND problem IS NOT NULL",
  );
  const remove = database.prepare("DELETE FROM outbox WHERE id = ? AND problem IS NOT NULL");
  return {
    find: (environmentId: string, threadId: string): ReadonlyArray<OutboxEntry> =>
      find
        .all(environmentId, threadId)
        .map((row) => entryOf(row as Row))
        .filter(({ start }) => start !== null),
    /** Inside the caller's transaction. Throws when another window sends it again by now. */
    remove: (id: string): void => {
      if (remove.run(id).changes !== 1) throw new Error("This message was sent again.");
    },
  };
}
