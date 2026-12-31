/** What can be done with the marked thing: open, answer, change, remove, copy. */
import { whenBack } from "./came-late.ts";
import type { Entry, Result } from "../../client/types.ts";
import { filesIn } from "../files/named.ts";
import { openNamed } from "../files/open.ts";
import { clockTime, count } from "../format.ts";
import type { App } from "../types.ts";
import type { EntryOf, Item } from "./arrange.ts";
import { readable } from "./contexts.ts";
import { readsOnly } from "./moved.ts";
import { chooseNamed, namedFiles, namedThings } from "./named-things.ts";
import { openableOf } from "./opens.ts";
import type { Desk, MarkedActs } from "./types.ts";
import { readDetail, wordsOf } from "./words.ts";

const NOTHING: MarkedActs = { enter: null, edit: null, remove: null, copy: null };

/**
 * Its undo never sends it again: the turn could be over by then, and that would start the agent. It goes back to where it
 * was written, with its files, or to what was put aside when something else stands there.
 */
export function removeQueued({ app, handle, reader, ref }: Desk, entry: EntryOf<"queued">): void {
  reader.expects(entry.key);
  let files: ReadonlyArray<{ readonly name: string; readonly bytes: Uint8Array }> = [];
  const remove = async (): Promise<Result> => {
    // Once it is removed nobody has them any more.
    const read = await Promise.all(
      entry.attachments.map((file) => app.client.attachmentBytes(ref.environmentId, file)),
    );
    files = read.flatMap((file, index) =>
      file.ok ? [{ name: entry.attachments[index]!.name, bytes: file.bytes }] : [],
    );
    return handle.cancelQueued(entry.key);
  };
  const bringBack = async (): Promise<Result> => {
    // The page may be closed by now.
    const open = app.client.open(ref);
    try {
      const { draft } = open;
      const isFree = draft.get() === "" && draft.attachments.get().length === 0;
      const box = isFree ? draft : open.queuedBox(entry.key);
      box.set(entry.text);
      let lost = entry.attachments.length - files.length;
      for (const file of files) if (!(await box.attach(file)).ok) lost += 1;
      if (!isFree) {
        const aside = await app.client.stashDraft(box, ref.environmentId);
        if (!aside.ok) return aside;
      }
      const where = isFree
        ? "Back in the box, not sent."
        : "Put aside, not sent. ^S in an empty box brings it back.";
      const missing = lost > 0 ? ` ${count(lost, "file")} could not be brought back.` : "";
      // After the general words for an undo.
      app.clock.later(0, () => app.say(`${where}${missing}`));
      return { ok: true };
    } finally {
      open.close();
    }
  };
  void app.act(remove, { say: "Removed. ^Z undoes", undo: bringBack });
}

function nameOf(item: Item): string {
  if (item.kind === "group") return "Calls";
  if (item.kind === "agents") return "Agents";
  if (item.kind === "attachment") return "File name";
  if (item.kind !== "entry") return "Text";
  const { entry } = item;
  switch (entry.kind) {
    case "message":
      return entry.from === "agent" ? "Answer" : "Message";
    case "tool":
      return "Call and output";
    case "plan":
      return "Plan";
    case "tasks":
      return "Tasks";
    case "thought":
      return "Thought";
    case "error":
      return "Error";
    default:
      return "Text";
  }
}

/** `Answer copied, 12 lines.` */
const copied = (app: App, text: string, what: string) => {
  const lines = text.trimEnd().split("\n").length;
  app.copy(text, what, lines > 1 ? count(lines, "line") : undefined);
};

/** Whether a message can get to the agent now: nothing runs, or T3 can steer it. */
export const takesNow = ({ handle }: Pick<Desk, "handle">): boolean => {
  const { running, deliveries } = handle.get();
  return !running || deliveries.includes("steer");
};
/** Why nothing gets to the agent before it is done, or null. The end is what the person can do about it. */
export const takesNothing = (desk: Pick<Desk, "handle">, instead: string): string | null =>
  takesNow(desk) ? null : `The agent takes nothing while it works. ${instead}`;
export const NEXT_IN_LINE = "Your message goes next.";

export function actsOf(
  desk: Desk,
  item: Item | null,
  host: {
    readonly browse: () => void;
    readonly openChanges: (item: Extract<Item, { kind: "changes" }>) => void;
  },
): MarkedActs {
  if (item === null) return NOTHING;
  const { app, handle, box, opens } = desk;
  const whyNot = readsOnly(desk);
  const refuse = () => app.fail(whyNot ?? "");

  const enter = (): MarkedActs["enter"] => {
    if (item.kind === "changes")
      return {
        words: "open",
        run: () => host.openChanges(item),
      };
    if (item.kind === "attachment") {
      const { pictures } = desk;
      return { words: pictures.enterWords(item.file), run: () => pictures.enter(item.file) };
    }
    if (item.kind === "entry") {
      const { entry } = item;
      if (whyNot !== null && (entry.kind === "queued" || entry.kind === "unconfirmed"))
        return { words: "sends nothing", run: refuse, sends: true };
      if (entry.kind === "queued" && !takesNow(desk))
        return {
          words: "waits for the agent",
          run: () => app.fail(takesNothing(desk, NEXT_IN_LINE) ?? ""),
        };
      if (entry.kind === "queued")
        return {
          words: "send now",
          run: () => void app.act(() => handle.sendQueuedNow(entry.key), { say: "Sent now." }),
        };
      if (entry.kind === "unconfirmed")
        return {
          words: "send again",
          run: () =>
            void handle.retryUnconfirmed(entry.key).then((result) => {
              if (!result.ok) app.fail(result.message);
            }),
        };
      if (entry.kind === "elsewhere") return { words: "open in the browser", run: host.browse };
      if ("thread" in entry && entry.thread !== null) {
        const { thread } = entry;
        return { words: "open", run: () => app.openThread(thread, { aside: true }) };
      }
    }
    const text = item.kind === "entry" && item.entry.kind === "message" ? item.entry.text : "";
    const openable = openableOf(item, opens);
    const files = openable === null && item.kind === "entry" ? filesIn(item.entry) : [];
    const others = openable === null ? namedThings(desk, text) : [];
    const named = others.length === 0 ? [] : [...others, ...namedFiles(app, desk.ref, files)];
    const [only] = named;
    if (only)
      return {
        words: named.length === 1 ? `open the ${only.kind}` : "open what it names",
        run: () => (named.length === 1 ? only.open() : chooseNamed(app, named)),
      };
    if (files.length > 0)
      return {
        words: files.length === 1 ? "open the file" : "open a file",
        run: () => openNamed(app, desk.ref, files),
      };
    return openable && { words: openable.open ? "close" : "open", run: openable.run };
  };

  // What hangs on a message belongs to it.
  const isMessage = item.kind === "entry" || item.kind === "attachment";
  const edit = (): MarkedActs["edit"] => {
    if (!isMessage) return null;
    const { entry } = item;
    if (entry.kind === "queued")
      return {
        words: "edit",
        name: "Edit the queued message",
        blocked: whyNot,
        run: () => {
          desk.edit.start(entry, "read");
        },
      };
    if (entry.kind !== "message" || entry.from !== "you") return null;
    return {
      words: "edit from here",
      name: "Edit from here",
      blocked:
        whyNot ??
        (handle.get().running
          ? "The agent is working. Stop it first with ^C ^C."
          : desk.away()
            ? "Going back needs the connection."
            : desk.canGoBack(entry)
              ? null
              : `This thread cannot go back to ${clockTime(entry.at)}.`),
      run: () => {
        const { isHere } = whenBack(desk);
        void handle.canRewind(entry.id).then((can) => {
          if (can === null) {
            app.fail(`This thread cannot go back to ${clockTime(entry.at)}.`);
            return;
          }
          if (!isHere()) return;
          box.enter({ kind: "from", key: entry.key, text: entry.text });
          desk.go("write");
        });
      },
    };
  };

  const remove = (): MarkedActs["remove"] => {
    if (!isMessage) return null;
    const { entry } = item;
    if (entry.kind === "queued")
      return {
        words: "remove",
        name: "Remove the queued message",
        blocked: whyNot,
        run: () => removeQueued(desk, entry),
      };
    if (entry.kind === "subagent") {
      const agent = desk.agents.find(entry);
      if (!agent?.canStop) return null;
      return {
        words: "stop",
        name: "Stop this agent",
        blocked: whyNot,
        run: () =>
          app.open({
            kind: "choose",
            title: `Stop ${entry.label}?`,
            text: "What it has done so far stays.",
            answers: [
              {
                key: "y",
                label: "Stop it",
                run: () => void app.act(() => desk.agents.stop(agent.key), { say: "Stopped." }),
              },
              { key: "n", label: "Let it work", run: () => {} },
            ],
          }),
      };
    }
    if (entry.kind === "setup")
      return entry.canCancel
        ? {
            words: "cancel",
            name: "Cancel the setup",
            blocked: whyNot,
            run: () => void app.act(handle.cancelSetup, { say: "Cancelled." }),
          }
        : null;
    if (entry.kind !== "unconfirmed") return null;
    return {
      words: "discard",
      name: "Discard the message",
      // It never left this computer.
      blocked: null,
      run: () => void app.act(() => handle.discardUnconfirmed(entry.key), { say: "Discarded." }),
    };
  };

  const copy = (): MarkedActs["copy"] => {
    const text = (): { readonly entry: Entry | null; readonly words: string } | null => {
      if (item.kind === "group")
        return { entry: null, words: [item.entry, ...item.calls].map(wordsOf).join("\n") };
      if (item.kind === "agents")
        return { entry: null, words: item.agents.map(wordsOf).join("\n") };
      if (item.kind === "attachment") return { entry: null, words: item.file.name };
      if (item.kind !== "entry") return null;
      const isWritten =
        item.entry.kind === "queued" ||
        item.entry.kind === "unconfirmed" ||
        (item.entry.kind === "message" && item.entry.from !== "agent");
      const words = wordsOf(item.entry);
      return { entry: item.entry, words: isWritten ? readable(words).trim() : words };
    };
    const found = text();
    if (found === null || found.words === "") return null;
    const { entry, words } = found;
    const more = entry !== null && (entry.kind === "plan" || ("more" in entry && entry.more));
    return {
      run: () => {
        if (!more) {
          copied(app, words, nameOf(item));
          return;
        }
        void handle.detail(entry.key).then((raw) => {
          copied(app, readDetail(entry, raw)?.full || words, nameOf(item));
        });
      },
    };
  };
  /** The key was meant for the message that stood under the bar until a moment ago. */
  const unlessSlipped = <Act extends { readonly run: () => void }>(act: Act | null): Act | null =>
    act && {
      ...act,
      run: () => {
        if (!desk.reader.slipped()) return act.run();
        desk.reader.expects(null);
        app.say(
          "Nothing was done: the marked message has just left the queue. Again does it.",
          true,
        );
      },
    };
  return {
    enter: unlessSlipped(enter()),
    edit: unlessSlipped(edit()),
    remove: unlessSlipped(remove()),
    copy: copy(),
  };
}
