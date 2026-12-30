/** Keeping order in the list: pins and places, archive, titles, and what can be copied. */
import type { Result, ThreadRow } from "../../client/types.ts";
import { shorten } from "../../ui/text/cells.ts";
import { count } from "../format.ts";
import { projectOf } from "../new-thread/project.ts";
import { confirmed } from "../confirm.ts";
import { mayNot } from "../rights.ts";
import type { Action, App, Possible } from "../types.ts";
import { anyCan, ticked, withAll } from "./many.ts";
import type { ThreadList } from "./page.ts";
import { whatIsOpen } from "./shells.ts";

const onlyInList = ["list"];
/** Letters of a title inside of a sentence. */
const NAMED = 32;

const connected = (app: App, row: ThreadRow): true | string => {
  const refused = mayNot(app, row.ref.environmentId, "orchestration:operate");
  if (refused !== null) return refused;
  const host = app.overview().hosts.find((each) => each.environmentId === row.ref.environmentId);
  return (
    host === undefined ||
    host.phase === "connected" ||
    `${host.label} is not connected. Reading still works.`
  );
};
const idle = (app: App, row: ThreadRow): true | string =>
  row.runningSince === null
    ? connected(app, row)
    : "The agent still works here. Stop it or let it finish first.";

interface Change {
  readonly can: (app: App, row: ThreadRow) => true | string;
  readonly run: (app: App, row: ThreadRow) => Promise<Result>;
  readonly undo: (app: App, row: ThreadRow) => Promise<Result>;
  /** `pinned`: "3 threads pinned". */
  readonly words: string;
  /** For one thread. */
  readonly say: string;
  readonly undoes: string;
  /** What `^Z` cannot bring back: `without its terminals`. */
  readonly loses?: string | undefined;
}
/** For the ticked threads, or the one it is about. */
const change = (
  app: App,
  { can, run, undo, words, say, undoes, loses }: Change,
  after?: (row: ThreadRow) => void,
) => {
  const rows = ticked(app);
  if (rows.length > 0) {
    void withAll(app, rows, {
      can: (row) => can(app, row),
      run: (row) => run(app, row),
      undo: (row) => undo(app, row),
      words,
      loses,
    });
    return;
  }
  const row = app.target();
  if (!row) return;
  void app
    .act(() => run(app, row), {
      say: loses === undefined ? `${say} ^Z undoes` : `${say} ^Z brings it back ${loses}`,
      ...(loses !== undefined && { undone: `“${shorten(row.title, NAMED)}” is back, ${loses}.` }),
      about: row.key,
      undoes,
      undo: () => undo(app, row),
    })
    .then((done) => done && after?.(row));
};

const allPinned = (app: App) => {
  const rows = ticked(app);
  return rows.length > 0 ? rows.every(({ pinned }) => pinned) : app.target()?.pinned === true;
};
/** Asks only where a setting wants it, because both can be taken back. */
const unlessUnasked = (app: App, what: "archive" | "unpin", run: () => void) => {
  if (!app.settings().askBefore.includes(what)) {
    run();
    return;
  }
  const rows = ticked(app);
  const name = rows.length > 0 ? count(rows.length, "thread") : (app.target()?.title ?? "it");
  const verb = what === "archive" ? "Archive" : "Unpin";
  confirmed(
    app,
    `${verb} ${name}?`,
    "^Z takes it back.",
    `${verb} ${rows.length > 1 ? "them" : "it"}`,
    run,
  );
};
const pin = (app: App) => {
  const on = !allPinned(app);
  if (on) setPin(app, on);
  else unlessUnasked(app, "unpin", () => setPin(app, on));
};
const setPin = (app: App, on: boolean) =>
  change(app, {
    can: connected,
    run: (_app, { ref }) => app.client.pin(ref, on),
    undo: (_app, { ref }) => app.client.undoPin(ref),
    words: on ? "pinned" : "no longer pinned",
    say: on ? "Pinned." : "No longer pinned.",
    undoes: on ? "Pin" : "Unpin",
  });

/** Whoever put the open thread away is done with it. */
const leave = (app: App) => {
  const isHere = app.here();
  return () => {
    if (isHere() && app.page().places().includes("conversation")) app.leave(app.page());
  };
};
const archive = (app: App) => {
  const rows = meantOf(app);
  const loses = rows.length > 1 ? "without their terminals" : "without its terminals";
  change(
    app,
    {
      can: idle,
      run: (_app, { ref }) => app.client.archiveThread(ref),
      undo: (_app, { ref }) => app.client.unarchiveThread(ref),
      words: "archived",
      say: "Archived. ^K “Archived threads” has it.",
      undoes: "Archive",
      ...(whatIsOpen(app, rows) !== null && { loses }),
    },
    leave(app),
  );
};

/** The ticked threads, or the one it is about. */
const meantOf = (app: App): ReadonlyArray<ThreadRow> => {
  const rows = ticked(app);
  const one = app.target();
  return rows.length > 0 ? rows : one ? [one] : [];
};
/** Its terminals end with it, so that is asked whatever the settings say. */
function askToArchive(app: App): void {
  const rows = meantOf(app);
  const open = whatIsOpen(app, rows);
  if (open === null) {
    unlessUnasked(app, "archive", () => archive(app));
    return;
  }
  const several = rows.length > 1;
  confirmed(
    app,
    `Archive ${several ? count(rows.length, "thread") : rows[0]!.title}?`,
    `${open} Archiving closes ${several ? "their" : "its"} terminals and drops their text. ^Z brings back only the ${several ? "threads" : "thread"}.`,
    `Archive ${several ? "them" : "it"}`,
    () => archive(app),
  );
}

function remove(app: App): void {
  const rows = ticked(app);
  const meant = meantOf(app);
  const first = meant[0];
  if (!first) return;
  const deleteFirst = () => {
    const close = leave(app);
    void app
      .act(() => app.client.deleteThread(first.ref), { say: "Deleted.", about: first.key })
      .then((done) => done && close());
  };
  const open = whatIsOpen(app, meant);
  if (rows.length === 0 && open === null && !app.settings().askBefore.includes("delete")) {
    deleteFirst();
    return;
  }
  const what = meant.length === 1 ? first.title : count(meant.length, "thread");
  app.open({
    kind: "choose",
    title: `Delete ${what}?`,
    text: `${meant.length === 1 ? "The conversation is" : "The conversations are"} gone for good. Files, branches and worktrees stay.${open === null ? "" : ` ${open} What runs there ends, and its text is gone too.`}`,
    answers: [
      { key: "a", label: "Archive instead", run: () => askToArchive(app) },
      {
        key: "y",
        label: meant.length === 1 ? "Delete it" : `Delete all ${meant.length}`,
        run: () => {
          if (rows.length > 0)
            void withAll(app, rows, {
              can: (row) => idle(app, row),
              run: ({ ref }) => app.client.deleteThread(ref),
              words: "deleted",
            });
          else deleteFirst();
        },
      },
      { key: "n", label: "Keep", run: () => {} },
    ],
  });
}

const canMove =
  (to: "up" | "down") =>
  (app: App): Possible => {
    const row = app.target();
    if (!row) return false;
    if (!row.pinned && app.settings().listOrder === "created")
      return "The list is in the order of age. Settings, “Order” changes that.";
    const known = connected(app, row);
    if (known !== true) return known;
    if (row.moves[to]) return true;
    if (row.shelf !== "active") return "Only threads that are not settled or snoozed can be moved.";
    return `It is the ${to === "up" ? "first" : "last"} here${row.pinned ? " that is pinned" : ""} already.`;
  };
const moveTo = (to: "up" | "down" | "top" | "bottom") => (app: App) => {
  const row = app.target();
  if (!row) return;
  (app.page() as ThreadList).mark(row.key);
  void app.act(() => app.client.moveInList(row.ref, to), { about: row.key });
};

const one = (use: (app: App, row: ThreadRow) => Possible) => (app: App) => {
  const row = app.target();
  return row === null ? false : use(app, row);
};
const withRow = (run: (app: App, row: ThreadRow) => void) => (app: App) => {
  const row = app.target();
  if (row) run(app, row);
};
const pathOf = (app: App, row: ThreadRow) => row.worktree ?? projectOf(app, row)?.path ?? null;

export const manageActions: ReadonlyArray<Action> = [
  {
    id: "thread.pin",
    name: (app) => (allPinned(app) ? "Unpin thread" : "Pin thread"),
    terms: ["pin", "unpin", "top", "keep"],
    on: "thread",
    many: true,
    when: (app) => anyCan(app, (row) => connected(app, row)),
    run: pin,
  },
  {
    id: "thread.up",
    name: "Move up",
    terms: ["order", "arrange"],
    keys: ["shift+up"],
    shown: "Shift+↑",
    where: onlyInList,
    on: "thread",
    help: "change the order",
    helpKeys: "Shift+↑↓",
    when: canMove("up"),
    run: moveTo("up"),
  },
  {
    id: "thread.down",
    name: "Move down",
    terms: ["order", "arrange"],
    keys: ["shift+down"],
    shown: "Shift+↓",
    where: onlyInList,
    on: "thread",
    when: canMove("down"),
    run: moveTo("down"),
  },
  {
    id: "thread.top",
    name: "Move to the top",
    terms: ["order", "arrange", "first"],
    on: "thread",
    when: canMove("up"),
    run: moveTo("top"),
  },
  {
    id: "thread.retitle",
    name: (app) => (app.target()?.titleRunning ? "Writing a new title" : "Regenerate title"),
    terms: ["name", "rename"],
    on: "thread",
    when: one((app, row) => (row.titleRunning ? "It takes a few seconds." : connected(app, row))),
    run: withRow((app, { ref, title, key }) => {
      void app.busy("Writing a new title", app.client.regenerateTitle(ref)).then((done) => {
        if (!done.ok) app.fail(done.message);
        else {
          app.undo.push(() => app.client.rename(ref, title), key);
          app.say(`${done.title}  ^Z brings the old title back`);
        }
      });
    }),
  },
  {
    id: "thread.autoSettle",
    name: (app) =>
      app.target()?.autoSettle === false
        ? "Let it settle by itself again"
        : "Never settle by itself",
    terms: ["auto-settle", "automatic", "keep"],
    on: "thread",
    when: one(connected),
    run: withRow((app, { ref, autoSettle, key }) => {
      void app.act(() => app.client.autoSettle(ref, !autoSettle), {
        about: key,
        say: autoSettle
          ? "It stays until somebody settles it. ^Z undoes"
          : "It settles by the rules of its machine. ^Z undoes",
        undo: () => app.client.autoSettle(ref, autoSettle),
      });
    }),
  },
  {
    id: "thread.archive",
    name: "Archive thread",
    terms: ["hide", "away"],
    on: "thread",
    many: true,
    when: (app) => anyCan(app, (row) => idle(app, row)),
    run: askToArchive,
  },
  {
    id: "thread.delete",
    name: "Delete thread",
    danger: true,
    terms: ["remove", "forever"],
    on: "thread",
    many: true,
    when: (app) => anyCan(app, (row) => idle(app, row)),
    run: remove,
  },
];

/** They stand at the end of `m`, because their names look alike. */
export const copyActions: ReadonlyArray<Action> = [
  {
    id: "thread.copyLink",
    name: "Copy link",
    terms: ["url", "share", "reference"],
    on: "thread",
    when: one((_app, { link }) => link !== null || "The address of its machine is not known."),
    run: withRow((app, { link }) => {
      if (link !== null) app.copy(link, "Link");
    }),
  },
  {
    id: "thread.copyBranch",
    name: "Copy branch",
    terms: ["git", "name"],
    on: "thread",
    when: one((_app, { branch }) => branch !== null),
    run: withRow((app, { branch }) => {
      if (branch !== null) app.copy(branch, "Branch");
    }),
  },
  {
    id: "thread.copyPath",
    name: "Copy path",
    terms: ["folder", "worktree", "workspace"],
    on: "thread",
    when: one((app, row) => pathOf(app, row) !== null),
    run: withRow((app, row) => {
      const path = pathOf(app, row);
      if (path !== null) app.copy(path, "Path");
    }),
  },
  {
    id: "thread.copyCommand",
    name: "Copy the command that opens it in another terminal",
    terms: ["window", "pop out", "shell"],
    on: "thread",
    when: (app) => app.target() !== null,
    run: withRow((app, { ref }) => app.copy(`t3-tui ${ref.threadId}`, "Command")),
  },
];
