/**
 * One draft per box and running client, so two clients typing in the same thread never overwrite each other. What a
 * closed or crashed client left is taken over by the next one that opens the thread.
 */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date, effecttsgo/crypto-random-uuid -- runs before the Effect runtime exists
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { createSignal, type Source } from "./signal.ts";
import { standing } from "./areas/attachments/standing.ts";
import { type LeftBehind, leaveBehind, leftBehind } from "./drafts-left.ts";
import { refusedStarts } from "./outbox.ts";
import { ownedByOther, patiently, type Store, transaction } from "./store.ts";
import type { UploadStates } from "./areas/attachments/types.ts";
import type { WantedFile } from "./worker/protocol.ts";
import { storedStash } from "./areas/stash/store.ts";
import type { StashArea } from "./areas/stash/types.ts";
import type { Attachment, AttachmentSource, Draft, Failure, Result, Signal } from "./types.ts";

const TAKEN = "It is not put aside any more.";
const NOT_SAVED =
  "This could not be saved right now. Try again, and check the free disk space if that does not help.";
const UNSAVED =
  "Drafts cannot be saved right now. They stay in this window and are saved as soon as it works again.";
const failure = (message: string): Failure => ({ ok: false, message });
const WRITE_EVERY_MS = 200;
const AGAIN_MS = 250;
const ENDED_MS = 30_000;
/** Another window may hold the file for a moment. Only when it takes longer the person has to know. */
const TELL_AFTER_MS = 10_000;
/** How long quitting waits for the file, before the drafts go into one of their own. */
const LEAVING_MS = 2_000;
export const threadDraft = (environmentId: string, threadId: string) =>
  `${environmentId}:${threadId}`;
export const queuedDraft = (
  { environmentId, threadId }: { readonly environmentId: string; readonly threadId: string },
  runId: string,
) => `queued:${environmentId}:${encodeURIComponent(threadId)}:${encodeURIComponent(runId)}`;
/** What Esc left of such a change, for ^Z. */
export const leftDraft = (...of: Parameters<typeof queuedDraft>) =>
  queuedDraft(...of).replace("queued:", "left:");
export const newThreadDraft = (environmentId: string, projectId: string) =>
  `new:${environmentId}:${projectId}`;
export const answerDraft = (environmentId: string, requestId: string, questionId: string) =>
  `answer:${environmentId}:${requestId}:${questionId}`;
/** What was already answered of the requests of a thread, see `areas/asks/half-answered.ts`. */
export const formDraft = (environmentId: string, threadId: string) =>
  `form:${environmentId}:${threadId}`;
/** A line that is no message, see `areas/lines`. The name stands last, so it can be anything. */
export const lineDraft = (environmentId: string, name: string) => `line:${environmentId}:${name}`;
const NONE: ReadonlyArray<Attachment> = [];

const environmentOf = (key: string) =>
  key.replace(/^(?:queued|left|new|answer|line|form):/u, "").split(":", 1)[0]!;

/** Copies of attached files. */
export interface DraftFiles {
  /** How they get to their machine. */
  readonly uploads: Signal<UploadStates>;
  /** Everything the open drafts hold. */
  readonly want: (files: ReadonlyArray<WantedFile>) => void;
  readonly retry: (id: string) => void;
  readonly add: (source: AttachmentSource) => Promise<Attachment | Failure>;
  readonly drop: (attachments: ReadonlyArray<Pick<Attachment, "id">>) => void;
  /** Under new ids, for a second owner. */
  readonly copy: (attachments: ReadonlyArray<Attachment>) => ReadonlyArray<Attachment>;
}

export interface Drafts extends Omit<StashArea, "dropStash"> {
  readonly dropStash: (id: string) => Result;
  /** `environment:thread`, or `new:environment:project` for the box of a new thread. */
  readonly open: (key: string) => Draft;
  /** Threads with a draft. */
  readonly keys: Signal<ReadonlySet<string>>;
  /** The worker stored `text` as a message and removed the draft from the disk. What was typed since then stays. */
  readonly sent: (key: string, text: string) => void;
  /** Text and files of two open boxes change places. */
  readonly swap: (one: string, other: string) => void;
  /** See `takeBackStarts` in types.ts. `key`: the box they come back to. */
  readonly takeStarts: (
    refs: ReadonlyArray<{ readonly environmentId: string; readonly threadId: string }>,
    key: string | null,
  ) => boolean;
  /** Empties a box whose text and files went elsewhere. */
  readonly end: (key: string) => void;
  readonly forget: (environmentId: string) => void;
  /** Drafts of a machine, those of other windows too, as `forget` would remove them. */
  readonly of: (environmentId: string) => ReadonlyArray<{ key: string; text: string }>;
  /** Those whose key begins so and that could be opened here: not those of windows that still run. */
  readonly beginning: (start: string) => ReadonlyArray<{ key: string; text: string }>;
  /**
   * What stands under this key here and in windows that ended, the newest first. It is gone from there with the next
   * writing, in one step with whatever is set until then.
   */
  readonly takeTexts: (key: string) => ReadonlyArray<string>;
  /** The boxes for new threads that hold something, the newest first. `isElsewhere`: in a window that still runs. */
  readonly ofNewThreads: () => ReadonlyArray<{
    readonly key: string;
    readonly text: string;
    readonly files: number;
    readonly isElsewhere: boolean;
  }>;
  /** Counts whenever any text or its owner changes. */
  readonly changes: Signal<number>;
  /** Never fails: what cannot be written now is kept and tried again. */
  readonly flush: () => void;
  /** One sentence while drafts have not reached the disk for some time. */
  readonly problem: Signal<string | null>;
  /** The last try, for the end of the program. Nothing is written after it. */
  readonly leave: () => void;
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
  const texts = database.prepare("SELECT key, client, text FROM drafts ORDER BY updated_at");
  const everyNew = database.prepare(
    "SELECT key, client, text, attachments FROM drafts WHERE key LIKE 'new:%' ORDER BY updated_at DESC",
  );
  const stash = storedStash(store);
  const refused = refusedStarts(store);
  const open = new Map<string, OpenDraft>();
  /** The box behind what the interface holds. */
  const keyOf = new WeakMap<Draft, string>();
  const unsaved = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  /** Machines whose drafts still have to go from the disk. */
  const forgotten = new Set<string>();
  /** Drafts of clients that are gone and are shown here already, by their old owner. */
  const taken = new Map<string, Set<string>>();
  const take = (key: string, owner: string) =>
    void taken.set(key, (taken.get(key) ?? new Set()).add(owner));
  /** Whether the draft of this key and owner can be opened here. */
  const isFree = (key: string, owner: unknown) =>
    !ownedByOther(store, owner) && taken.get(key)?.has(String(owner)) !== true;
  /** What a client could only leave in a file of its own. */
  let left: ReadonlyArray<LeftBehind> = leftBehind(store.folder);
  const problem = createSignal<string | null>(null);
  const keys = createSignal<ReadonlySet<string>>(new Set());
  const changes = createSignal(0);
  let failingSince: number | null = null;
  let gone = false;

  const isEmpty = ({ text, attachments }: OpenDraft) =>
    text.get() === "" && attachments.get().length === 0;
  /** Its box here says what counts, even when it was just emptied. */
  const isTouched = (key: string) => {
    const draft = open.get(key);
    return draft !== undefined && (!isEmpty(draft) || unsaved.has(key));
  };
  const readKeys = () => {
    const found = new Set<string>();
    for (const row of all.all()) {
      const key = String(row.key);
      if (isTouched(key) || forgotten.has(environmentOf(key))) continue;
      if (!ownedByOther(store, row.client)) found.add(key);
    }
    for (const [key, draft] of open) if (!isEmpty(draft)) found.add(key);
    // A change of a queued message that nobody saved is something unsent in its thread too.
    for (const key of found)
      if (key.startsWith("queued:")) {
        const [, environmentId, threadId = ""] = key.split(":");
        found.add(threadDraft(environmentId!, decodeURIComponent(threadId)));
      }
    return found;
  };
  const publishKeys = () => {
    changes.set(changes.get() + 1);
    let next: ReadonlySet<string>;
    try {
      next = readKeys();
    } catch {
      return;
    }
    const now = keys.get();
    if (next.size !== now.size || [...next].some((key) => !now.has(key))) keys.set(next);
  };
  const want = () =>
    files.want(
      [...open].flatMap(([key, { attachments }]) =>
        attachments
          .get()
          .map((file) => ({ environmentId: environmentOf(key) as EnvironmentId, file })),
      ),
    );

  /** Everything that is still to be written, as one step. Returns the files that nothing needs any more. */
  const writeAll = () =>
    transaction(database, () => {
      const loose: Array<Attachment> = [];
      const put = (key: string, owner: string, text: string, files_: ReadonlyArray<Attachment>) =>
        text === "" && files_.length === 0
          ? remove.run(key, owner)
          : write.run(key, owner, text, JSON.stringify(files_), Date.now());
      for (const { forgotten: machines } of left)
        for (const machine of machines) forgotten.add(machine);
      if (forgotten.size > 0)
        for (const row of all.all()) {
          if (!forgotten.has(environmentOf(String(row.key)))) continue;
          loose.push(...attachmentsOf(row));
          remove.run(String(row.key), String(row.client));
        }
      for (const { drafts } of left)
        for (const draft of drafts) put(draft.key, draft.client, draft.text, draft.attachments);
      for (const [key, owners] of taken) for (const owner of owners) remove.run(key, owner);
      for (const key of unsaved) {
        const draft = open.get(key);
        put(key, client, draft?.text.get() ?? "", draft?.attachments.get() ?? NONE);
      }
      return loose;
    });
  const pending = () => unsaved.size > 0 || forgotten.size > 0 || taken.size > 0 || left.length > 0;

  /** Writes what is pending, or tries again shortly. The keyboard waits for `patience` at most. */
  const save = (patience: number): boolean => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (gone || !pending()) return true;
    let loose: ReadonlyArray<Attachment>;
    try {
      loose = patiently(store, patience, writeAll);
    } catch {
      failingSince ??= performance.now();
      if (performance.now() - failingSince >= TELL_AFTER_MS) problem.set(UNSAVED);
      timer = setTimeout(() => save(0), AGAIN_MS);
      return false;
    }
    const imported = left;
    left = [];
    for (const { remove: removeFile } of imported) removeFile();
    for (const set of [unsaved, forgotten, taken]) set.clear();
    failingSince = null;
    problem.set(null);
    if (loose.length > 0) files.drop(loose);
    if (imported.length > 0) publishKeys();
    return true;
  };
  /** While another client is known to hold the file, asking again must not cost the keyboard anything. */
  const patience = () => (failingSince === null ? store.patience : 0);
  const flush = () => void save(patience());

  /** Takes over the newest draft without a running owner; older ones wait behind it. */
  const adopt = (key: string): OpenDraft => {
    const find = () => candidates.all(key).find((row) => isFree(key, row.client));
    const shown = (row: Record<string, unknown> | undefined): OpenDraft =>
      row === undefined
        ? { text: createSignal(""), attachments: createSignal(NONE) }
        : {
            text: createSignal(String(row.text)),
            attachments: createSignal(attachmentsOf(row)),
          };
    try {
      // Most boxes have no draft, and then nothing is written.
      if (find() === undefined) return shown(undefined);
      return patiently(store, patience(), () =>
        transaction(database, () => {
          const row = find();
          if (row !== undefined && row.client !== client) {
            remove.run(key, String(row.client));
            write.run(key, client, String(row.text), String(row.attachments), Date.now());
          }
          return shown(row);
        }),
      );
    } catch {
      // Reading works while another client writes, so the draft is there at once and changes its owner later.
      try {
        const row = find();
        if (row !== undefined && row.client !== client) {
          take(key, String(row.client));
          unsaved.add(key);
          timer ??= setTimeout(() => save(0), AGAIN_MS);
        }
        return shown(row);
      } catch {
        return shown(undefined);
      }
    }
  };

  /** The text of every draft of these keys, as it is here or else on the disk, the newest one. */
  const textsOf = (
    isOne: (key: string) => boolean,
    isOurs: (key: string, owner: unknown) => boolean,
  ) => {
    const found = new Map<string, string>();
    try {
      for (const row of texts.all())
        if (
          isOne(String(row.key)) &&
          !forgotten.has(environmentOf(String(row.key))) &&
          isOurs(String(row.key), row.client)
        )
          found.set(String(row.key), String(row.text));
    } catch {
      // What is open here is known all the same.
    }
    for (const [key, draft] of open)
      if (isOne(key))
        if (!isEmpty(draft)) found.set(key, draft.text.get());
        else if (unsaved.has(key)) found.delete(key);
    return Array.from(found, ([key, text]) => ({ key, text }));
  };

  save(store.patience);
  publishKeys();
  store.revision.subscribe(publishKeys);
  // That a window has ended tells nobody, and then its drafts show in the list here.
  setInterval(publishKeys, ENDED_MS).unref?.();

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
    stashOthers: (box, environmentId) => {
      const key = keyOf.get(box);
      if (key === undefined) return 0;
      try {
        const others = () =>
          candidates
            .all(key)
            .filter((row) => row.client !== client && !ownedByOther(store, row.client));
        if (others().length === 0) return 0;
        const moved = transaction(database, () =>
          others().map((row) => {
            stash.put({
              id: crypto.randomUUID(),
              environmentId,
              text: String(row.text),
              attachments: attachmentsOf(row),
              at: Date.now(),
            });
            remove.run(key, String(row.client));
          }),
        );
        store.changed();
        publishKeys();
        return moved.length;
      } catch {
        // They stay where they are until the next time.
        return 0;
      }
    },
    dropStash: (id) => {
      let entry: ReturnType<typeof stash.take>;
      try {
        entry = transaction(database, () => stash.take(id));
      } catch {
        return failure(NOT_SAVED);
      }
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
        unsaved.add(key);
        publishKeys();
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
        takeOver: () => {
          if (isTouched(key)) return;
          const found = adopt(key);
          if (isEmpty(found)) return;
          text.set(found.text.get());
          attachments.set(found.attachments.get());
          publishKeys();
          want();
        },
        detach: (id) => {
          const removed = attachments.get().filter((file) => file.id === id);
          if (removed.length === 0) return;
          attachments.set(attachments.get().filter((file) => file.id !== id));
          files.drop(removed);
          changed();
          want();
        },
        stand: (places) => {
          const next = standing(attachments.get(), places);
          if (next === attachments.get()) return;
          attachments.set(next);
          changed();
        },
        takeFiles: (from, ids) => {
          const other = keyOf.get(from);
          const source = other === undefined ? undefined : open.get(other);
          if (other === undefined || source === undefined || other === key) return;
          const all = source.attachments.get();
          const moved = all.filter(({ id }) => ids.has(id));
          if (moved.length === 0) return;
          source.attachments.set(all.filter(({ id }) => !ids.has(id)));
          attachments.set([...attachments.get(), ...moved]);
          // Both in one step on the disk, so that no file is lost or there twice.
          unsaved.add(other);
          changed();
          want();
        },
        putBack: (given) => {
          const here = new Set(attachments.get().map(({ id }) => id));
          const missing = files.copy(given.filter(({ id }) => !here.has(id)));
          if (missing.length === 0) return;
          attachments.set([...attachments.get(), ...missing]);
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
      draft.text.set("");
      draft.attachments.set(NONE);
      // An older state of it can still be on the disk when the last one never got there.
      if (unsaved.has(key)) timer ??= setTimeout(flush, WRITE_EVERY_MS);
      publishKeys();
      want();
    },
    swap: (one, other) => {
      const [from, to] = [open.get(one), open.get(other)];
      if (!from || !to) return;
      const [text, files_] = [from.text.get(), from.attachments.get()];
      from.text.set(to.text.get());
      from.attachments.set(to.attachments.get());
      to.text.set(text);
      to.attachments.set(files_);
      unsaved.add(one).add(other);
      flush();
      publishKeys();
      want();
    },
    takeStarts: (refs, key) => {
      try {
        const [first, ...others] = refs.flatMap((ref) =>
          refused.find(ref.environmentId, ref.threadId),
        );
        if (first === undefined) return false;
        const box = key === null ? undefined : (open.get(key) ?? adopt(key));
        const isTaken = key !== null && box !== undefined && isEmpty(box);
        if (isTaken) {
          open.set(key, box);
          replace(key, first.text, first.attachments, () => {
            for (const { id } of [first, ...others]) refused.remove(id);
          });
        } else {
          transaction(database, () => {
            for (const { id } of others) refused.remove(id);
          });
          store.changed();
        }
        files.drop(others.flatMap(({ attachments }) => attachments));
        return isTaken;
      } catch {
        // Whatever could not be done now is still in the list.
        return false;
      }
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
      forgotten.add(environmentId);
      for (const [key, draft] of open) {
        if (environmentOf(key) !== environmentId) continue;
        unsaved.delete(key);
        taken.delete(key);
        draft.text.set("");
        draft.attachments.set(NONE);
      }
      flush();
      publishKeys();
      want();
    },
    of: (environmentId) =>
      textsOf(
        (key) => environmentOf(key) === environmentId,
        () => true,
      ),
    beginning: (start) => textsOf((key) => key.startsWith(start), isFree),
    takeTexts: (key) => {
      const own = open.get(key);
      let found: ReadonlyArray<string> = [];
      try {
        found = candidates.all(key).flatMap((row) => {
          if (!isFree(key, row.client) || (row.client === client && own !== undefined)) return [];
          take(key, String(row.client));
          return [String(row.text)];
        });
      } catch {
        // Whatever could not be read now stays where it is.
      }
      const here = own?.text.get() ?? "";
      if (here !== "") {
        own!.text.set("");
        unsaved.add(key);
      }
      timer ??= setTimeout(flush, WRITE_EVERY_MS);
      return here === "" ? found : [here, ...found];
    },
    ofNewThreads: () => {
      const isOne = (key: string) => key.startsWith("new:");
      const own = [...open].flatMap(([key, draft]) =>
        isOne(key) && !isEmpty(draft)
          ? [
              {
                key,
                text: draft.text.get(),
                files: draft.attachments.get().length,
                isElsewhere: false,
                isSaved: !unsaved.has(key),
              },
            ]
          : [],
      );
      try {
        const rows = everyNew.all().flatMap((row) => {
          const key = String(row.key);
          const isElsewhere = ownedByOther(store, row.client);
          if (forgotten.has(environmentOf(key)) || (!isElsewhere && !isFree(key, row.client)))
            return [];
          // What is open here says itself what is in it, at the place the disk has for it.
          if (row.client === client && open.has(key))
            return own.filter((each) => each.key === key && each.isSaved);
          const files = attachmentsOf(row).length;
          return [{ key, text: String(row.text), files, isElsewhere }];
        });
        return [...own.filter(({ isSaved }) => !isSaved), ...rows];
      } catch {
        return own;
      }
    },
    changes,
    problem,
    leave: () => {
      if (gone) return;
      if (!save(LEAVING_MS)) {
        if (timer !== null) clearTimeout(timer);
        leaveBehind(store.folder, client, {
          forgotten: [...forgotten],
          drafts: [
            ...left.flatMap(({ drafts }) => drafts),
            ...[...taken].flatMap(([key, owners]) =>
              Array.from(owners, (owner) => ({
                key,
                client: owner,
                text: "",
                attachments: NONE,
              })),
            ),
            ...[...unsaved].map((key) => {
              const draft = open.get(key);
              return {
                key,
                client,
                text: draft?.text.get() ?? "",
                attachments: draft?.attachments.get() ?? NONE,
              };
            }),
          ],
        });
        for (const { remove: removeFile } of left) removeFile();
      }
      gone = true;
    },
  };
}
