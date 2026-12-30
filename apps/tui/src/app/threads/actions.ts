/** What can be done with a thread, marked in the list or open. */
import type { ThreadRow } from "../../client/types.ts";
import type { Action, App } from "../types.ts";
import { nextForYou } from "./state.ts";

const BOTH = ["list", "read"];

const isNews = (app: App) => {
  const row = app.target();
  return row !== null && (row.unread || row.woke);
};

const about = (test: (row: ThreadRow) => boolean | string) => (app: App) => {
  const row = app.target();
  return row === null ? false : test(row);
};
const withThread = (run: (app: App, row: ThreadRow) => void) => (app: App) => {
  const row = app.target();
  if (row) run(app, row);
};
const isOpen = (app: App) => app.page().places().includes("conversation");

/** Finished with the open thread: on to the next one that needs you, or back to the list. */
function moveOn(app: App, row: ThreadRow) {
  if (!isOpen(app)) return;
  const next = nextForYou(app);
  if (next && next.key !== row.key) app.openThread(next.ref);
  else app.leave(app.page());
}

function settle(app: App, row: ThreadRow) {
  const { shelf, snoozedUntil, ref } = row;
  const settled = shelf === "settled";
  void app
    .act(() => app.client.settle(ref, !settled), {
      say: settled ? "Reopened. ^Z undoes" : "Settled, now at the end of the list. ^Z undoes",
      about: row.key,
      undo: () =>
        shelf === "snoozed"
          ? app.client.snooze(ref, snoozedUntil)
          : app.client.settle(ref, settled),
    })
    .then((done) => {
      if (done && !settled) moveOn(app, row);
    });
}

function snooze(app: App, row: ThreadRow) {
  const { ref, shelf, snoozedUntil } = row;
  if (shelf === "snoozed") {
    void app.act(() => app.client.snooze(ref, null), {
      say: "Awake again. ^Z undoes",
      about: row.key,
      undo: () => app.client.snooze(ref, snoozedUntil),
    });
    return;
  }
  void app.client.snoozeChoices(ref.environmentId).then((choices) => {
    const names = Math.max(...choices.map(({ label }) => label.length));
    app.open({
      kind: "choose",
      title: "Snooze",
      answers: choices.slice(0, 9).map(({ label, when, until }, index) => ({
        key: String(index + 1),
        label: label.padEnd(names),
        note: when,
        run: () =>
          void app
            .act(() => app.client.snooze(ref, until), {
              say: `Snoozed: ${[label, when].filter(Boolean).join(", ")}. ^Z undoes`,
              about: row.key,
              undo: () =>
                shelf === "settled" ? app.client.settle(ref, true) : app.client.snooze(ref, null),
            })
            .then((done) => {
              if (done) moveOn(app, row);
            }),
      })),
    });
  });
}

const canChange = (row: ThreadRow, app: App) => {
  const host = app.overview().hosts.find((each) => each.environmentId === row.ref.environmentId);
  return (
    host === undefined ||
    host.phase === "connected" ||
    `${host.label} is not connected. Reading still works.`
  );
};
const reachable = (app: App) => {
  const row = app.target();
  return row === null ? false : canChange(row, app);
};

/** The server refuses these as well. Known beforehand, the reason can be said in words that help. */
const canSettle = (app: App) => {
  const can = reachable(app);
  const status = app.target()?.status;
  if (can !== true || app.target()?.shelf === "settled") return can;
  if (status === "approval") return "This thread waits for your approval. Answer it, then settle.";
  return status === "working" || status === "preparing"
    ? "The agent still works here. Stop it or let it finish, then settle."
    : true;
};
const canSnooze = (app: App) => {
  const can = reachable(app);
  const status = app.target()?.status;
  return can === true && (status === "approval" || status === "request")
    ? "This thread waits for your answer, so it would wake at once."
    : can;
};

export const threadActions: ReadonlyArray<Action> = [
  {
    id: "thread.settle",
    name: (app) => (app.target()?.shelf === "settled" ? "Unsettle thread" : "Settle thread"),
    terms: ["done", "archive", "finish", "reopen", "bring back", "restore"],
    keys: ["s"],
    where: BOTH,
    on: "thread",
    hint: (app) => (app.target()?.shelf === "settled" ? "reopen" : "settle"),
    help: "settle, snooze",
    helpKeys: "s z",
    when: canSettle,
    run: withThread(settle),
  },
  {
    id: "thread.snooze",
    name: (app) => (app.target()?.shelf === "snoozed" ? "Wake thread" : "Snooze thread"),
    terms: ["later", "wake"],
    keys: ["z"],
    where: BOTH,
    on: "thread",
    hint: (app) => (app.target()?.shelf === "snoozed" ? "wake" : "snooze"),
    when: canSnooze,
    run: withThread(snooze),
  },
  {
    id: "thread.unread",
    name: (app) => (isNews(app) ? "Mark read" : "Mark unread"),
    keys: ["u"],
    where: ["list"],
    on: "thread",
    hint: (app) => (isNews(app) ? "read" : "unread"),
    help: "read or unread",
    when: (app) => {
      const can = reachable(app);
      if (can !== true) return can;
      return about(
        (row) =>
          row.unread ||
          row.woke ||
          row.status === "ready" ||
          "Only a finished thread can be unread.",
      )(app);
    },
    run: withThread((app, row) => {
      if (row.unread || row.woke)
        void app.act(() => app.client.markRead(row.ref), { say: "Marked as read." });
      else void app.act(() => app.client.markUnread(row.ref), { say: "Marked as unread." });
    }),
  },
  {
    id: "thread.rename",
    name: "Rename thread",
    terms: ["title"],
    keys: ["r"],
    where: ["list"],
    on: "thread",
    hint: "rename",
    help: "rename",
    when: reachable,
    run: withThread((app, row) => {
      const { ref, title } = row;
      app.open({
        kind: "ask",
        title: "Rename thread",
        placeholder: "The new title",
        text: title,
        enter: "rename",
        run: (text) => {
          if (text.trim() === "") return "A title cannot be empty.";
          if (text.trim() !== title)
            void app.act(() => app.client.rename(ref, text), {
              say: "Renamed. ^Z undoes",
              about: row.key,
              undo: () => app.client.rename(ref, title),
            });
          return null;
        },
      });
    }),
  },
  {
    id: "thread.copyId",
    name: "Copy thread ID",
    on: "thread",
    when: (app) => app.target() !== null,
    run: withThread((app, { ref }) => app.copy(ref.threadId, "Thread ID")),
  },
];
