/**
 * One draft per box and running client, so two clients typing in the same thread never overwrite each other. What a
 * closed or crashed client left is taken over by the next one that opens the thread.
 */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date, effecttsgo/crypto-random-uuid -- runs before the Effect runtime exists
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { createSignal, type Source } from "./signal.ts";
import { ownedByOther, type Store, transaction } from "./store.ts";
import type { UploadStates } from "./areas/attachments/types.ts";
import type { WantedFile } from "./worker/protocol.ts";
import { storedStash } from "./areas/stash/store.ts";
import type { StashArea } from "./areas/stash/types.ts";
import type { Attachment, AttachmentSource, Draft, Failure, Result, Signal } from "./types.ts";

const TAKEN = "It is not put aside any more.";
const NOT_SAVED = "This could not be saved on this machine. Check the free disk space.";
const failure = (message: string): Failure => ({ ok: false, message });
const WRITE_EVERY_MS = 200;
export const threadDraft = (environmentId: string, threadId: string) =>
  `${environmentId}:${threadId}`;
export const queuedDraft = (environmentId: string, runId: string) =>
  `queued:${environmentId}:${runId}`;
export const newThreadDraft = (environmentId: string, projectId: string) =>
  `new:${environmentId}:${projectId}`;
export const answerDraft = (environmentId: string, requestId: string, questionId: string) =>
  `answer:${environmentId}:${requestId}:${questionId}`;
const NONE: ReadonlyArray<Attachment> = [];

const environmentOf = (key: string) =>
  key.replace(/^(?:queued|new|answer):/u, "").split(":", 1)[0]!;

/** Copies of attached files. */
export interface DraftFiles {
  /** How they get to their machine. */
  readonly uploads: Signal<UploadStates>;
  /** Everything the open drafts hold. */
  readonly want: (files: ReadonlyArray<WantedFile>) => void;
  readonly retry: (id: string) => void;
  readonly add: (source: AttachmentSource) => Promise<Attachment | Failure>;
  readonly drop: (attachments: ReadonlyArray<Pick<Attachment, "id">>) => void;
}

export interface Drafts extends Omit<StashArea, "dropStash"> {
  readonly dropStash: (id: string) => Result;
  /** `environment:thread`, or `new:environment:project` for the box of a new thread. */
  readonly open: (key: string) => Draft;
  /** Threads with a draft. */
  readonly keys: Signal<ReadonlySet<string>>;
  /** The worker stored `text` as a message and removed the draft from the disk. What was typed since then stays. */
  readonly sent: (key: string, text: string) => void;
  /** Empties a box whose text and files went elsewhere. */
  readonly end: (key: string) => void;
  readonly forget: (environmentId: string) => void;
  readonly flush: () => void;
}

interface OpenDraft {
  readonly text: Source<string>;
  readonly attachments: Source<ReadonlyArray<Attachment>>;
}

const attachmentsOf = (row: Record<string, unknown>) =>
  JSON.parse(String(row.attachments)) as ReadonlyArray<Attachment>;

/** The drafts as the worker sees them: only on disk, where the interface puts them before it sends one. */
export interface StoredDrafts {
  /** Removes the draft when it still says `text`. Runs inside the caller's transaction. */
  readonly consume: (key: string, text: string) => void;
  /** Files that drafts still need. */
  readonly files: () => ReadonlyArray<string>;
}

export function storedDrafts({ database, client }: Store): StoredDrafts {
  const remove = database.prepare("DELETE FROM drafts WHERE key = ? AND client = ? AND text = ?");
  const all = database.prepare("SELECT attachments FROM drafts");
  return {
    consume: (key, text) => void remove.run(key, client, text),
    files: () => all.all().flatMap((row) => attachmentsOf(row).map((file) => file.id)),
  };
}

export function createDrafts(store: Store, files: DraftFiles): Drafts {
  const { database, client } = store;
  const write = database.prepare(
    `INSERT INTO drafts (key, client, text, attachments, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT DO UPDATE SET text = excluded.text, attachments = excluded.attachments, updated_at = excluded.updated_at`,
  );
  const remove = database.prepare("DELETE FROM drafts WHERE key = ? AND client = ?");
  const candidates = database.prepare(
    "SELECT client, text, attachments FROM drafts WHERE key = ? ORDER BY updated_at DESC",
  );
  const all = database.prepare("SELECT key, client, attachments FROM drafts");
  const stash = storedStash(store);
  const open = new Map<string, OpenDraft>();
  /** The box behind what the interface holds. */
  const keyOf = new WeakMap<Draft, string>();
  const unsaved = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const isEmpty = ({ text, attachments }: OpenDraft) =>
    text.get() === "" && attachments.get().length === 0;
  const readKeys = () => {
    const found = new Set<string>();
    for (const row of all.all()) {
      const key = String(row.key);
      if (!open.has(key) && !ownedByOther(store, row.client)) found.add(key);
    }
    for (const [key, draft] of open) if (!isEmpty(draft)) found.add(key);
    return found;
  };
  const keys = createSignal<ReadonlySet<string>>(readKeys());
  const publishKeys = () => {
    const next = readKeys();
    const now = keys.get();
    if (next.size !== now.size || [...next].some((key) => !now.has(key))) keys.set(next);
  };
  store.revision.subscribe(publishKeys);
  const want = () =>
    files.want(
      [...open].flatMap(([key, { attachments }]) =>
        attachments
          .get()
          .map((file) => ({ environmentId: environmentOf(key) as EnvironmentId, file })),
      ),
    );

  const flush = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (unsaved.size === 0) return;
    transaction(database, () => {
      for (const key of unsaved) {
        const draft = open.get(key);
        if (draft === undefined || isEmpty(draft)) remove.run(key, client);
        else
          write.run(
            key,
            client,
            draft.text.get(),
            JSON.stringify(draft.attachments.get()),
            Date.now(),
          );
      }
    });
    unsaved.clear();
  };

  /** Takes over the newest draft without a running owner; older ones wait behind it. */
  const adopt = (key: string): OpenDraft =>
    transaction(database, () => {
      const left = candidates.all(key).find((row) => !ownedByOther(store, row.client));
      if (left === undefined) return { text: createSignal(""), attachments: createSignal(NONE) };
      if (left.client !== client) {
        remove.run(key, String(left.client));
        write.run(key, client, String(left.text), String(left.attachments), Date.now());
      }
      return {
        text: createSignal(String(left.text)),
        attachments: createSignal(attachmentsOf(left)),
      };
    });

  /** Writes a box to the disk together with what `also` does, or changes nothing. */
  const replace = (
    key: string,
    text: string,
    files_: ReadonlyArray<Attachment>,
    also: () => void,
  ) => {
    const draft = open.get(key)!;
    transaction(database, () => {
      also();
      if (text === "" && files_.length === 0) remove.run(key, client);
      else write.run(key, client, text, JSON.stringify(files_), Date.now());
    });
    unsaved.delete(key);
    draft.text.set(text);
    draft.attachments.set(files_);
    store.changed();
    publishKeys();
    want();
  };

  return {
    keys,
    flush,
    stash: { get: stash.get, subscribe: stash.subscribe },
    stashDraft: async (box, environmentId) => {
      const key = keyOf.get(box);
      if (key === undefined) return failure("This box cannot be put aside.");
      const text = box.get();
      const attachments = box.attachments.get();
      if (text.trim() === "" && attachments.length === 0)
        return failure("There is nothing to put aside.");
      const id = crypto.randomUUID();
      try {
        replace(key, "", NONE, () =>
          stash.put({ id, environmentId, text, attachments, at: Date.now() }),
        );
      } catch {
        return failure(NOT_SAVED);
      }
      return { ok: true };
    },
    unstash: async (id, box) => {
      const key = keyOf.get(box);
      const draft = key === undefined ? undefined : open.get(key);
      if (key === undefined || draft === undefined) return failure("This box cannot take it.");
      if (!isEmpty(draft)) return failure("Send or clear what you typed first.");
      const entry = stash.get().find((candidate) => candidate.id === id);
      if (entry === undefined) return failure(TAKEN);
      try {
        replace(key, entry.text, entry.attachments, () => {
          if (stash.take(id) === null) throw new Error(TAKEN);
        });
      } catch (error) {
        return failure(error instanceof Error && error.message === TAKEN ? TAKEN : NOT_SAVED);
      }
      return { ok: true };
    },
    dropStash: (id) => {
      const entry = transaction(database, () => stash.take(id));
      if (entry === null) return failure(TAKEN);
      files.drop(entry.attachments);
      store.changed();
      return { ok: true };
    },
    open: (key) => {
      let known = open.get(key);
      if (known === undefined) {
        known = adopt(key);
        open.set(key, known);
        if (known.attachments.get().length > 0) want();
      }
      const { text, attachments } = known;
      const changed = () => {
        publishKeys();
        unsaved.add(key);
        timer ??= setTimeout(flush, WRITE_EVERY_MS);
      };
      const box: Draft = {
        get: text.get,
        subscribe: text.subscribe,
        set: (next) => {
          if (next === text.get()) return;
          text.set(next);
          changed();
        },
        attachments: { get: attachments.get, subscribe: attachments.subscribe },
        uploads: files.uploads,
        retryUpload: files.retry,
        attach: async (source) => {
          const added = await files.add(source).catch(() => ({
            ok: false as const,
            message: "The file could not be copied. Check the free disk space.",
          }));
          if ("ok" in added) return added;
          attachments.set([...attachments.get(), added]);
          changed();
          want();
          return { ok: true };
        },
        detach: (id) => {
          const removed = attachments.get().filter((file) => file.id === id);
          if (removed.length === 0) return;
          attachments.set(attachments.get().filter((file) => file.id !== id));
          files.drop(removed);
          changed();
          want();
        },
      };
      keyOf.set(box, key);
      return box;
    },
    sent: (key, text) => {
      const draft = open.get(key);
      if (draft?.text.get() !== text) return;
      unsaved.delete(key);
      draft.text.set("");
      draft.attachments.set(NONE);
      publishKeys();
      want();
    },
    end: (key) => {
      const draft = open.get(key);
      if (draft === undefined) return;
      draft.text.set("");
      draft.attachments.set(NONE);
      unsaved.add(key);
      flush();
      publishKeys();
      want();
    },
    forget: (environmentId) => {
      const belongs = (key: string) =>
        key.startsWith(`${environmentId}:`) ||
        key.startsWith(`new:${environmentId}:`) ||
        key.startsWith(`queued:${environmentId}:`) ||
        key.startsWith(`answer:${environmentId}:`);
      transaction(database, () => {
        for (const row of all.all()) {
          if (!belongs(String(row.key))) continue;
          files.drop(attachmentsOf(row));
          remove.run(String(row.key), String(row.client));
        }
      });
      for (const [key, draft] of open) {
        if (!belongs(key)) continue;
        unsaved.delete(key);
        draft.text.set("");
        draft.attachments.set(NONE);
      }
      publishKeys();
      want();
    },
  };
}
