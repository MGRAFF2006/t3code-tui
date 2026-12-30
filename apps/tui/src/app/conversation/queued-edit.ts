/** Editing a message that still waits. It can start, change or go meanwhile, and what was typed must outlive all of that. */
import { whenBack } from "./came-late.ts";
import type { Attachment, Entry } from "../../client/types.ts";
import { count } from "../format.ts";
import type { LineState } from "../../ui/blocks/line.ts";
import type { EntryOf } from "./arrange.ts";
import type { Mode } from "./box.ts";
import type { Desk } from "./types.ts";

type Back = "read" | "write";

/** Enter pressed while the message started was meant to save it. */
const FRESH_MS = 1_000;
const AGAIN = "Here is your change again. It is not saved yet.";
const ENDED = {
  started: ["It has started", "It started with the old text."],
  removed: ["It was removed elsewhere", "It was removed elsewhere."],
  changed: ["It was changed elsewhere", "It was changed elsewhere."],
} as const;

export interface QueuedEdit {
  /** Puts a queued message into the box. The draft waits aside. */
  readonly start: (entry: EntryOf<"queued">, back: Back) => void;
  /** Takes up a change that was left, also after the message has started. What there is to say about it comes back. */
  readonly resume: (key: string, back: Back, line: LineState) => string;
  /** After every change of the thread. True when the change has just become a message of its own. */
  readonly follow: () => boolean;
  readonly save: (key: string) => void;
  /** The box has just become something else, so Enter would do what nobody meant. */
  readonly justEnded: () => boolean;
  /** Says what happened while another page was in front. */
  readonly tell: () => void;
}

export const sameFiles = (one: ReadonlyArray<Attachment>, other: ReadonlyArray<Attachment>) =>
  one.length === other.length && one.every(({ id }, at) => id === other[at]!.id);

export function createQueuedEdit(
  desk: Desk,
  host: { readonly isShown: () => boolean; readonly remove: (entry: EntryOf<"queued">) => void },
): QueuedEdit {
  const { app, box, go, handle, ref } = desk;
  /** Saved from here. T3 shows the old words a moment longer. */
  const saved = new Map<string, { readonly old: string; readonly now: string }>();
  let left: ReadonlyArray<string> | null = null;
  let said = "";
  /** Said while the machine was away. */
  let kept: string | null = null;
  let untold: (() => void) | null = null;
  let endedAt = -Infinity;

  const waiting = (key: string) =>
    handle
      .get()
      .entries.find(
        (entry): entry is EntryOf<"queued"> => entry.kind === "queued" && entry.key === key,
      );
  /** The message of that turn, once it is no longer in the queue. */
  const sent = (key: string, text: string | undefined) => {
    const isIt = (entry: Entry): entry is EntryOf<"message"> =>
      entry.kind === "message" &&
      entry.from === "you" &&
      (entry.runId === key || (entry.steered && entry.text === text));
    return handle.get().entries.findLast(isIt);
  };
  const textOf = (entry: EntryOf<"queued">): string => {
    const own = saved.get(entry.key);
    return own?.old === entry.text ? own.now : entry.text;
  };
  const say = (words: string, tell: (words: string) => void = app.say) => {
    said = words;
    if (host.isShown()) tell(words);
    else untold = () => tell(words);
  };

  const enter = (key: string, back: Back, line?: LineState) => {
    const entry = waiting(key);
    const draft = handle.queuedBox(key);
    box.enter({
      kind: "queued",
      key,
      text: entry ? textOf(entry) : (sent(key, undefined)?.text ?? ""),
      back,
      files: { own: (entry ?? sent(key, undefined))?.attachments ?? [], draft },
    });
    // As it was left, with the cursor and the files where they were.
    if (line) box.change(line);
    else if (draft.get() !== "") box.replace(draft.get());
  };
  /** Files T3 has go along as copies. */
  const bring = async (files: ReadonlyArray<Attachment>) => {
    let lost = 0;
    for (const file of files) {
      const read = await app.client.attachmentBytes(ref.environmentId, file);
      const added = read.ok && (await handle.draft.attach({ name: file.name, bytes: read.bytes }));
      if (!added || !added.ok) lost += 1;
    }
    if (lost > 0) app.fail(`${count(lost, "file")} of the old message could not be taken along.`);
  };
  const become = (mode: Mode, how: keyof typeof ENDED) => {
    const own = new Set(mode.files?.own.map(({ id }) => id));
    const files = box.files().filter(({ id }) => own.has(id));
    const aside = handle.queuedBox(mode.key);
    box.adopt(() => handle.takeEdit(mode.key), own);
    if (files.length > 0) void bring(files);
    endedAt = app.clock.now();
    const words = `${ENDED[how][1]} Yours is a new message now`;
    if (aside.get().trim() === "" && aside.attachments.get().length === 0) return say(`${words}.`);
    void app.client.stashDraft(aside, ref.environmentId).then((put) =>
      put.ok
        ? // Longer than one row, and what is said is cut there.
          say(`${words}, and the draft is put aside. ^S in an empty box brings it back.`, app.fail)
        : app.fail(put.message),
    );
  };

  const follow = (): boolean => {
    const { loading, entries } = handle.get();
    if (kept !== null && !desk.away()) {
      app.unsay(kept);
      kept = null;
    }
    if (loading || entries.length === 0) return false;
    if (left === null && (!desk.away() || handle.editsLeft().every((key) => waiting(key)))) {
      left = handle.editsLeft();
      for (const key of left) {
        if (box.mode() !== null) break;
        // It was saved after all.
        if (waiting(key)?.text === handle.queuedBox(key).get()) handle.queuedBox(key).set("");
        else {
          enter(key, "write");
          if (desk.requests.current() === null) go("write");
          if (waiting(key)) say(AGAIN);
        }
      }
    }
    const mode = box.mode();
    if (mode?.kind !== "queued" || desk.away()) return false;
    const { key, text = "" } = mode;
    const entry = waiting(key);
    // The files of a message that was saved from here have other numbers now.
    if (
      entry &&
      textOf(entry) === text &&
      (saved.has(key) || sameFiles(entry.attachments, mode.files?.own ?? []))
    )
      return false;
    const how = entry ? "changed" : sent(key, text) ? "started" : "removed";
    if (!box.isUnchanged()) {
      become(mode, how);
      return true;
    }
    box.leave();
    if (entry) {
      enter(key, mode.back ?? "read");
      say(`${ENDED[how][0]}. This is its text now.`);
    } else {
      go(mode.back ?? "read");
      say(`${ENDED[how][0]}.`);
    }
    return false;
  };

  const resume = (key: string, back: Back, line: LineState) => {
    handle.bringEdit(key);
    enter(key, back, line);
    go("write");
    said = AGAIN;
    follow();
    return said;
  };

  return {
    follow,
    resume,
    start: (entry, back) => {
      enter(entry.key, back);
      go("write");
    },
    save: (key) => {
      const back = box.mode()?.back ?? "read";
      const files = box.files();
      const line = box.line();
      const text = box.text().trim();
      const entry = waiting(key);
      if (text === "" && files.length === 0) {
        box.leave();
        go(back);
        if (entry) host.remove(entry);
        return;
      }
      box.leave("keep");
      go(back);
      if (entry) saved.set(key, { old: entry.text, now: text });
      const { isHere } = whenBack(desk);
      void handle.editQueued(key, text, files).then((result) => {
        if (result.ok) {
          if (box.mode()?.key !== key) {
            const done = handle.queuedBox(key);
            done.set("");
            for (const { id } of done.attachments.get()) done.detach(id);
          }
          app.say("Changed.");
          return;
        }
        saved.delete(key);
        // Something else is edited by now. The change is kept with the message until the thread is opened again.
        if (box.mode() !== null || !isHere()) return app.fail(result.message);
        enter(key, back, line);
        go("write");
        const isWaiting = waiting(key) !== undefined;
        follow();
        if (isWaiting)
          app.fail(
            desk.away()
              ? (kept = `${desk.host()?.label ?? "The machine"} is not connected. Your change is still in the box.`)
              : result.message,
          );
      });
    },
    justEnded: () => box.mode() === null && app.clock.now() - endedAt < FRESH_MS,
    tell: () => {
      if (untold === null) return;
      untold();
      untold = null;
    },
  };
}
