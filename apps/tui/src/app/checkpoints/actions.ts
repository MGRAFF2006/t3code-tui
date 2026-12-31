/** Going back in a conversation, branching off from it, and bringing a branch back. */
import type { Entry, ThreadRef } from "../../client/types.ts";
import { nameOfMessage } from "../conversation/contexts.ts";
import type { Conversation, Desk } from "../conversation/types.ts";
import { clockTime, count } from "../format.ts";
import { needing } from "../rights.ts";
import type { Action, App } from "../types.ts";

type Message = Extract<Entry, { kind: "message" }>;

const conversation = (app: App): Conversation | null => {
  const page = app.page();
  return page.places().includes("conversation") ? (page as Conversation) : null;
};
const READ = ["conversation:read"];

/** The message under the bar, or the one that what is under it hangs on. */
function marked(app: App): Message | null {
  const page = conversation(app);
  const item = page?.desk.where() === "read" ? page.markedItem() : null;
  if (item?.kind !== "entry" && item?.kind !== "attachment") return null;
  return item.entry.kind === "message" ? item.entry : null;
}
const isYours = ({ from }: Message) => from !== "agent";

const nameOf = (app: App, { ref }: Desk) => `“${app.rowOf(ref)?.title ?? "The thread"}”`;

const cannotGoBack = ({ handle, box }: Desk): string | null =>
  handle.get().running
    ? "The agent is working. Stop it first with ^C ^C."
    : box.text().trim() !== "" || box.files().length > 0
      ? "Send or clear what is in the box first, because the old message goes there."
      : null;

function rewind(app: App, desk: Desk, message: Message): void {
  const { handle } = desk;
  const problem = cannotGoBack(desk);
  if (problem !== null) {
    app.fail(problem);
    return;
  }
  const isHere = app.here();
  void handle.canRewind(message.id).then((can) => {
    if (can === null) {
      app.fail("The thread cannot go back to this message.");
      return;
    }
    if (!isHere("Not rewound, you had gone on. ^K “Rewind” asks again.")) return;
    const { entries } = handle.get();
    const after = entries.slice(entries.findIndex(({ key }) => key === message.key) + 1);
    const yours = after.filter((entry) => entry.kind === "message" && isYours(entry)).length;
    const go = (files: boolean) => {
      const stays = app.here();
      void app
        .busy(`Going back to ${clockTime(message.at)}`, handle.rewind(message.id, { files }))
        .then((done) => {
          if (!done.ok) {
            app.fail(done.message);
            return;
          }
          if (!stays(`${nameOf(app, desk)} is back there. Your message is in its box.`)) return;
          desk.go("write");
          app.say("The thread is back there. Your message is in the box.");
        });
    };
    app.open({
      kind: "choose",
      title: `Rewind to ${clockTime(message.at)}`,
      text: `${yours === 0 ? "This message and its answer leave" : `This message, ${count(yours, "later one")} of yours and the answers leave`} the thread. Its text goes into the box.`,
      answers: [
        { key: "n", label: "Leave the thread as it is", run: () => {} },
        { key: "1", label: "Keep the files as they are", run: () => go(false) },
        ...(can.files ? [{ key: "2", label: "Also restore the files", run: () => go(true) }] : []),
      ],
    });
  });
}

function pickMessage(app: App, desk: Desk): void {
  const messages = desk.handle
    .get()
    .entries.filter((entry): entry is Message => entry.kind === "message" && isYours(entry))
    .toReversed();
  app.open({
    kind: "pick",
    title: "Rewind to before which message?",
    placeholder: "Words from the message",
    enter: "rewind",
    empty: "No message matches.",
    rows: (query) =>
      messages
        .filter(({ text }) => text.toLowerCase().includes(query.trim().toLowerCase()))
        .map((message) => ({
          key: message.key,
          title: nameOfMessage(message.text) || "Only attachments",
          right: clockTime(message.at),
          run: () => rewind(app, desk, message),
        })),
  });
}

async function fork(app: App, desk: Desk, from: Message | null): Promise<void> {
  const isHere = app.here();
  const made = await app.busy("Forking", desk.handle.fork(from?.id ?? null));
  if (!made.ok) {
    app.fail(made.message);
    return;
  }
  if (!isHere(`The fork of ${nameOf(app, desk)} is in the list.`)) return;
  app.openThread(made.ref);
  app.say("This is the fork. The thread it came from stays as it was.");
}

async function mergeBack(app: App, desk: Desk): Promise<void> {
  const isHere = app.here();
  const done = await app.busy("Merging back", desk.handle.mergeBack());
  if (!done.ok) {
    app.fail(done.message);
    return;
  }
  if (!isHere(`${nameOf(app, desk)} is merged back.`)) return;
  app.openThread(done.ref);
  app.say("The agent here learns what the fork did with your next message.");
}

const away = (desk: Desk): true | string => !desk.away() || "This needs the connection.";
/** The thread a fork came from. */
const sourceOf = (app: App): ThreadRef | null => {
  const page = conversation(app);
  if (!page) return null;
  return page.desk.handle.get().mergeTarget ?? app.rowOf(page.desk.ref)?.forkedFrom ?? null;
};
const isForkable = ({ handle }: Desk) =>
  handle.get().entries.some((entry) => entry.kind === "message" && entry.from === "agent");

export const checkpointActions: ReadonlyArray<Action> = needing(
  {
    "message.rewind": "orchestration:operate",
    "message.fork": "orchestration:operate",
    "thread.rewind": "orchestration:operate",
    "thread.fork": "orchestration:operate",
    "thread.mergeBack": "orchestration:operate",
  },
  [
    {
      id: "message.rewind",
      name: "Rewind to here",
      terms: ["checkpoint", "undo", "restore", "go back"],
      where: READ,
      on: "message",
      when: (app) => {
        const page = conversation(app);
        const message = marked(app);
        return page && message && isYours(message) ? away(page.desk) : false;
      },
      run: (app) => {
        const page = conversation(app);
        const message = marked(app);
        if (page && message) rewind(app, page.desk, message);
      },
    },
    {
      id: "message.fork",
      name: "Fork from here",
      terms: ["branch", "copy", "checkpoint"],
      where: READ,
      on: "message",
      when: (app) => {
        const page = conversation(app);
        return page && marked(app) && isForkable(page.desk) ? away(page.desk) : false;
      },
      run: (app) => {
        const page = conversation(app);
        if (page) void fork(app, page.desk, marked(app));
      },
    },
    {
      id: "thread.rewind",
      name: "Rewind conversation",
      terms: ["checkpoint", "undo", "restore", "go back"],
      when: (app) => {
        const page = conversation(app);
        if (!page) return false;
        const can = away(page.desk);
        return can === true ? (cannotGoBack(page.desk) ?? true) : can;
      },
      run: (app) => {
        const page = conversation(app);
        if (page) pickMessage(app, page.desk);
      },
    },
    {
      id: "thread.fork",
      name: "Fork thread",
      terms: ["branch", "copy", "checkpoint"],
      when: (app) => {
        const page = conversation(app);
        if (!page) return false;
        return isForkable(page.desk)
          ? away(page.desk)
          : "A fork needs at least one answer of the agent.";
      },
      run: (app) => {
        const page = conversation(app);
        if (page) void fork(app, page.desk, null);
      },
    },
    {
      id: "thread.mergeBack",
      name: (app) => {
        const source = sourceOf(app);
        return source ? `Merge back to ${app.rowOf(source)?.title ?? "the source thread"}` : "";
      },
      terms: ["fork", "source"],
      when: (app) => {
        const page = conversation(app);
        if (!page || sourceOf(app) === null) return false;
        const { mergeTarget, running } = page.desk.handle.get();
        if (mergeTarget !== null) return away(page.desk);
        return running
          ? "The agent is still working here."
          : "First let the agent finish a turn in this fork.";
      },
      run: (app) => {
        const page = conversation(app);
        if (page) void mergeBack(app, page.desk);
      },
    },
  ],
);
