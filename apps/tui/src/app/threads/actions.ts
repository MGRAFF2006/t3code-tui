/** What can be done with a thread, marked in the list or open. */
import type { ThreadRow } from "../../client/types.ts";
import { needing } from "../rights.ts";
import type { Action, App } from "../types.ts";
import { moment, named } from "../format.ts";
import { anyCan, canChange, listOf, ticked, withAll } from "./many.ts";
import { SETTLED, SNOOZED } from "./rows.ts";
import { nextForYou } from "./state.ts";
import { readWhen } from "./when.ts";

const BOTH = ["list", "read"];

const isNews = (app: App) => {
  const row = app.target();
  return row !== null && (row.unread || row.woke);
};

const withThread = (run: (app: App, row: ThreadRow) => void) => (app: App) => {
  const row = app.target();
  if (row) run(app, row);
};
const isOpen = (app: App) => app.page().places().includes("conversation");

/** Finished with the open thread: on to the next one that needs you, or back to the list. Not for whoever went on alone. */
function moveOn(app: App, row: ThreadRow, words: string, isHere: () => boolean) {
  if (!isOpen(app) || !isHere()) return;
  const next = nextForYou(app);
  if (!("none" in next) && next.key !== row.key) {
    app.openThread(next.ref);
    // What was said is gone with the page, and here it needs the name.
    app.say(`${named(row.title)} ${words}. ^Z undoes`);
  } else {
    app.leave(app.page());
    app.say(`${words[0]!.toUpperCase()}${words.slice(1)}. ^Z undoes`);
  }
}

const undoSettle = (app: App, { ref, shelf, snoozedUntil }: ThreadRow, settled: boolean) =>
  settled
    ? app.client.settle(ref, true)
    : shelf === "snoozed"
      ? app.client.snooze(ref, snoozedUntil)
      : app.client.undoSettle(ref);

/** The turn is over, but a subagent or something in the background goes on. T3 would settle it without a word. */
function settle(app: App, row: ThreadRow) {
  if (row.shelf === "settled" || row.status !== "waiting") {
    settleNow(app, row);
    return;
  }
  app.open({
    kind: "choose",
    title: "Something still works here",
    text: "A subagent or work in the background has not finished. It goes on out of sight once the thread is settled.",
    answers: [
      { key: "n", label: "Leave it in the list", run: () => {} },
      { key: "y", label: "Settle it all the same", run: () => settleNow(app, row) },
    ],
  });
}
function settleNow(app: App, row: ThreadRow) {
  const { shelf, ref } = row;
  const settled = shelf === "settled";
  const isHere = app.here();
  void app
    .act(() => app.client.settle(ref, !settled), {
      say: settled ? "Reopened. ^Z undoes" : "Settled, now at the end of the list. ^Z undoes",
      about: row.key,
      undoes: settled ? "Reopening" : "Settle",
      undo: () => undoSettle(app, row, settled),
    })
    .then((done) => {
      if (done && !settled) moveOn(app, row, "settled, now at the end of the list", isHere);
    });
}
/** They all go where most of them are not yet: settled, or back when all are. */
function settleAll(app: App, rows: ReadonlyArray<ThreadRow>) {
  const settled = rows.every(({ shelf }) => shelf === "settled");
  const meant = rows.filter(({ shelf }) => settled || shelf !== "settled");
  void withAll(app, meant, {
    can: (row) =>
      row.status === "waiting" && !settled
        ? "Something still works here. Settle it on its own."
        : canSettle(app, row),
    run: ({ ref }) => app.client.settle(ref, !settled),
    undo: (row) => undoSettle(app, row, settled),
    words: settled ? "reopened" : "settled",
  });
}

const undoSnooze = (app: App, { ref, shelf, snoozedUntil }: ThreadRow) =>
  shelf === "settled"
    ? app.client.settle(ref, true)
    : app.client.snooze(ref, shelf === "snoozed" ? snoozedUntil : null);

function askWhen(app: App, title: string, use: (until: number | null, words: string) => void) {
  app.open({
    kind: "ask",
    title: `${title} until`,
    placeholder: "3h, 2 days, 18:00, tomorrow 9:00, friday, 2027-01-05 09:00",
    enter: "snooze",
    run: (text) => {
      const now = app.clock.now();
      const read = readWhen(text, now);
      if (!read.ok) return read.message;
      use(read.at, moment(read.at, now));
      return null;
    },
  });
}

function chooseSnooze(
  app: App,
  row: ThreadRow,
  title: string,
  use: (until: number | null, words: string) => void,
) {
  void app.client.snoozeChoices(row.ref.environmentId).then((choices) => {
    const names = Math.max(...choices.map(({ label }) => label.length));
    app.open({
      kind: "choose",
      title,
      answers: [
        ...choices.slice(0, 8).map(({ label, when, until }, index) => ({
          key: String(index + 1),
          label: label.padEnd(names),
          note: when,
          run: () => use(until, [label, when].filter(Boolean).join(", ")),
        })),
        {
          key: String(Math.min(choices.length, 8) + 1),
          label: "Another time",
          run: () => askWhen(app, title, use),
        },
      ],
    });
  });
}

function snooze(app: App, row: ThreadRow) {
  const { ref, shelf, snoozedUntil } = row;
  if (shelf === "snoozed") {
    void app.act(() => app.client.snooze(ref, null), {
      say: "Awake again. ^Z undoes",
      about: row.key,
      undoes: "Waking",
      undo: () => app.client.snooze(ref, snoozedUntil),
    });
    return;
  }
  chooseSnooze(app, row, `Snooze ${named(row.title)}`, (until, words) => {
    const isHere = app.here();
    void app
      .act(() => app.client.snooze(ref, until), {
        say: `Snoozed: ${words}. ^Z undoes`,
        about: row.key,
        undoes: "Snooze",
        undo: () => undoSnooze(app, row),
      })
      .then((done) => {
        if (done) moveOn(app, row, `snoozed: ${words}`, isHere);
      });
  });
}
function snoozeAll(app: App, rows: ReadonlyArray<ThreadRow>) {
  const all = {
    can: (row: ThreadRow) => canSnooze(app, row),
    undo: (row: ThreadRow) => undoSnooze(app, row),
  };
  if (rows.every(({ shelf }) => shelf === "snoozed")) {
    void withAll(app, rows, {
      ...all,
      run: ({ ref }) => app.client.snooze(ref, null),
      words: "awake again",
    });
    return;
  }
  chooseSnooze(app, rows[0]!, `Snooze ${rows.length} threads`, (until, words) => {
    void withAll(app, rows, {
      ...all,
      run: ({ ref }) => app.client.snooze(ref, until),
      words: `snoozed: ${words}`,
    });
  });
}

const reachable = (app: App) => {
  const row = app.target();
  return row === null ? false : canChange(app, row);
};

/** The server refuses these as well. Known beforehand, the reason can be said in words that help. */
const canSettle = (app: App, row: ThreadRow) => {
  const can = canChange(app, row);
  const { status, shelf } = row;
  if (can !== true || shelf === "settled") return can;
  if (status === "approval") return "This thread waits for your approval. Answer it, then settle.";
  return status === "working" || status === "preparing"
    ? "The agent still works here. Stop it or let it finish, then settle."
    : true;
};
const canSnooze = (app: App, row: ThreadRow) => {
  const can = canChange(app, row);
  return can === true && (row.status === "approval" || row.status === "request")
    ? "This thread waits for your answer, so it would wake at once."
    : can;
};
const canRead = (app: App, row: ThreadRow) => {
  const can = canChange(app, row);
  if (can !== true) return can;
  return (
    row.unread || row.woke || row.status === "ready" || "Only a finished thread can be unread."
  );
};
/** For the ticked threads when there are any. */
const each =
  (
    one: (app: App, row: ThreadRow) => void,
    all: (app: App, rows: ReadonlyArray<ThreadRow>) => void,
  ) =>
  (app: App) => {
    const rows = ticked(app);
    const row = app.target();
    if (rows.length > 0) all(app, rows);
    else if (row) one(app, row);
  };

export const threadActions: ReadonlyArray<Action> = needing(
  {
    "thread.settle": "orchestration:operate",
    "thread.snooze": "orchestration:operate",
    "thread.unread": "orchestration:operate",
    "thread.rename": "orchestration:operate",
  },
  [
    {
      id: "thread.settle",
      name: (app) => (app.target()?.shelf === "settled" ? "Unsettle thread" : "Settle thread"),
      terms: ["settle", "unsettle", "done", "archive", "finish", "reopen", "bring back", "restore"],
      keys: ["s"],
      where: BOTH,
      on: "thread",
      hint: (app) => (app.target()?.shelf === "settled" ? "reopen" : "settle"),
      help: "settle, snooze",
      helpKeys: "s z",
      many: true,
      when: (app) => anyCan(app, (row) => canSettle(app, row)),
      run: each(settle, settleAll),
    },
    {
      id: "thread.snooze",
      name: (app) => (app.target()?.shelf === "snoozed" ? "Wake thread" : "Snooze thread"),
      terms: ["snooze", "unsnooze", "later", "wake"],
      keys: ["z"],
      where: BOTH,
      on: "thread",
      hint: (app) => (app.target()?.shelf === "snoozed" ? "wake" : "snooze"),
      many: true,
      when: (app) => anyCan(app, (row) => canSnooze(app, row)),
      run: each(snooze, snoozeAll),
    },
    {
      id: "thread.unread",
      name: (app) => (isNews(app) ? "Mark read" : "Mark unread"),
      keys: ["u"],
      where: ["list"],
      on: "thread",
      hint: (app) => (isNews(app) ? "read" : "unread"),
      help: "read or unread",
      many: true,
      when: (app) => anyCan(app, (row) => canRead(app, row)),
      run: each(
        (app, row) => {
          if (row.unread || row.woke)
            void app.act(() => app.client.markRead(row.ref), {
              say: "Marked as read.",
              about: row.key,
            });
          else
            void app.act(() => app.client.markUnread(row.ref), {
              say: "Marked as unread.",
              about: row.key,
            });
        },
        (app, rows) => {
          const news = rows.some(({ unread, woke }) => unread || woke);
          void withAll(app, rows, {
            can: (row) => canRead(app, row),
            run: ({ ref }) => (news ? app.client.markRead(ref) : app.client.markUnread(ref)),
            words: news ? "marked as read" : "marked as unread",
          });
        },
      ),
    },
    {
      id: "thread.tick",
      name: "Tick several threads",
      terms: ["select", "mark", "settle all", "snooze all", "archive all", "many", "multiple"],
      keys: ["v"],
      where: ["list"],
      hint: "tick",
      help: "tick several threads",
      when: (app) => app.target() !== null,
      run: (app) => {
        app.toList();
        listOf(app)?.tick();
      },
    },
    {
      id: "thread.tickNext",
      keys: ["space"],
      where: ["list:ticking"],
      help: "tick, once one is",
      when: (app) => app.target() !== null,
      run: (app) => listOf(app)?.tick(),
    },
    ...(
      [
        ["snoozed", "Snoozed threads", SNOOZED, ["later", "asleep"]],
        ["settled", "Settled threads", SETTLED, ["done", "finished", "old"]],
      ] as const
    ).map(([shelf, name, part, terms]): Action => ({
      id: `threads.${shelf}`,
      name,
      terms,
      when: (app) =>
        app.overview().threads.some((row) => row.shelf === shelf) ||
        (shelf === "settled" && app.client.older.get().count > 0) ||
        `No thread is ${shelf}.`,
      run: (app) => {
        app.toList();
        listOf(app)?.show(part);
      },
    })),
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
            if (text.trim() === title) return null;
            return app.enter(() => app.client.rename(ref, text), {
              say: "Renamed. ^Z undoes",
              about: row.key,
              undoes: "Renaming",
              undo: () => app.client.rename(ref, title),
            });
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
  ],
);
