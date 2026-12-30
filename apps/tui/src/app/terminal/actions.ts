/** The way to a terminal, what can be done with one, and the commands of the project. */
import type { ProjectAction } from "../../client/areas/terminals/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import { mayNot, needing } from "../rights.ts";
import type { Action, App } from "../types.ts";
import { newId } from "./known.ts";
import { createTerminalList, type TerminalListPage } from "./list.ts";
import { openTerminal, runInTerminal } from "./open.ts";
import type { TerminalPage } from "./page.ts";

const READ = ["terminal:read"];

const terminalOf = (app: App): TerminalPage | null => {
  const page = app.page();
  return page.places().includes("terminal") ? (page as TerminalPage) : null;
};
const listOf = (app: App): TerminalListPage | null => {
  const page = app.page();
  return page.places().includes("terminals") ? (page as TerminalListPage) : null;
};
const hasRow = (app: App) => listOf(app)?.row() != null;
const threadOf = (app: App): ThreadRef | null => app.page().thread?.() ?? null;
const inTerminal = (app: App) => terminalOf(app) !== null;
const withTerminal = (run: (page: TerminalPage) => void) => (app: App) => {
  const page = terminalOf(app);
  if (page) run(page);
};
const NO_THREAD = "Open a thread first. A terminal belongs to one.";

/** Looking at a shell already takes the right to use it. */
const OPERATE = "terminal:operate";
const canOpen = (app: App) => {
  const ref = threadOf(app);
  return ref === null ? NO_THREAD : (mayNot(app, ref.environmentId, OPERATE) ?? true);
};

export const terminalActions: ReadonlyArray<Action> = needing(
  { "terminal.end": OPERATE, "terminal.clear": OPERATE, "terminals.end": OPERATE },
  [
    {
      id: "terminal.toggle",
      name: (app) => (inTerminal(app) ? "Hide terminal" : "Terminal"),
      terms: ["shell", "console", "command line", "bash"],
      keys: ["ctrl+t"],
      hint: (app) => {
        const page = terminalOf(app);
        return page === null ? "terminal" : page.isTyping() ? "leave the shell" : "back";
      },
      help: (app) => (inTerminal(app) ? "out of the shell, then back" : "terminal"),
      // The way out of a shell is never closed.
      when: (app) => inTerminal(app) || canOpen(app),
      run: (app, key) => {
        const page = terminalOf(app);
        const ref = threadOf(app);
        if (page?.isTyping() && key !== undefined) page.read();
        else if (page) app.leave(page);
        else if (ref) openTerminal(app, ref);
      },
    },
    {
      id: "terminal.new",
      name: "New terminal",
      terms: ["shell"],
      on: "terminal",
      when: canOpen,
      run: (app) => {
        const ref = threadOf(app);
        if (!ref) return;
        const page = terminalOf(app);
        if (!page) {
          openTerminal(app, ref, newId(app, ref));
          return;
        }
        page.show(newId(app, ref));
        page.type();
      },
    },
    {
      id: "terminal.end",
      name: "Close terminal",
      keys: ["x"],
      where: READ,
      on: "terminal",
      hint: "close",
      help: "close this terminal",
      when: inTerminal,
      run: withTerminal((page) => page.end()),
    },
    {
      id: "terminal.ctrlT",
      keys: ["t"],
      where: READ,
      hint: "send ^T",
      help: "send ^T to the shell",
      when: inTerminal,
      run: withTerminal((page) => page.sendCtrlT()),
    },
    {
      id: "terminal.extend",
      keys: ["shift+up", "shift+down"],
      shown: "Shift ↑↓",
      where: READ,
      help: "mark several rows",
      when: inTerminal,
      run: (app, key) => terminalOf(app)?.extend(key === "shift+up" ? -1 : 1),
    },
    {
      id: "terminal.quote",
      name: (app) =>
        terminalOf(app)?.hasMarked()
          ? "Put the marked rows into the message"
          : "Put the last command into the message",
      terms: ["output", "attach", "quote", "rows"],
      keys: ["i"],
      atOnce: true,
      where: READ,
      on: "terminal",
      hint: "into the message",
      help: "last command or marked rows into the message",
      when: inTerminal,
      run: withTerminal((page) => page.quote()),
    },
    {
      id: "terminal.browse",
      name: "Open the link in this row",
      keys: ["b"],
      where: READ,
      on: "terminal",
      hint: "open link",
      help: "open the link in the row",
      when: (app) => terminalOf(app)?.link() != null,
      run: withTerminal((page) => page.browse()),
    },
    {
      id: "terminal.copyAll",
      name: "Copy everything in this terminal",
      on: "terminal",
      when: inTerminal,
      run: withTerminal((page) => page.copyAll()),
    },
    {
      id: "terminal.clear",
      name: "Clear terminal",
      on: "terminal",
      when: inTerminal,
      run: withTerminal((page) => page.clear()),
    },
    {
      id: "terminal.list",
      name: "Terminals",
      terms: ["running commands", "shells"],
      run: (app) => app.push(createTerminalList(app)),
    },
    {
      id: "terminals.end",
      name: "Close terminal",
      keys: ["x"],
      where: ["terminals"],
      on: "terminals",
      hint: "close",
      help: "close the marked terminal",
      when: hasRow,
      run: (app) => listOf(app)?.end(),
    },
    {
      id: "terminals.copy",
      name: "Copy its command",
      keys: ["c"],
      where: ["terminals"],
      on: "terminals",
      hint: "copy",
      help: "copy the command",
      when: hasRow,
      run: (app) => app.copy(listOf(app)?.row()?.label ?? "", "Command"),
    },
    {
      id: "terminals.thread",
      name: "Open its thread",
      on: "terminals",
      when: hasRow,
      run: (app) => {
        const row = listOf(app)?.row();
        if (row) app.openThread(row.ref);
      },
    },
  ],
  (app) => (listOf(app)?.row()?.ref ?? threadOf(app))?.environmentId,
);

/** What the project of a thread offers, asked once and again when somebody looks a minute later. */
const offered = new WeakMap<
  App["client"],
  Map<string, { readonly at: number; actions: ReadonlyArray<ProjectAction> }>
>();
const KEEP_MS = 60_000;
/** No answer yet, such as from a machine that is still loading, is no reason to offer nothing for a minute. */
const AGAIN_MS = 2_000;

/** Somebody changed them here. */
export const forgetCommands = (app: App) => void offered.delete(app.client);

/** The commands of the project by name, as in the desktop app. */
export function terminalCommands(app: App): ReadonlyArray<Action> {
  const ref = threadOf(app);
  if (!ref) return [];
  const known = offered.get(app.client) ?? new Map();
  offered.set(app.client, known);
  const key = `${ref.environmentId}:${app.rowOf(ref)?.projectId ?? ref.threadId}`;
  const now = app.clock.now();
  const before = known.get(key);
  if (!before || now - before.at > KEEP_MS) {
    const next = { at: now, actions: before?.actions ?? [] };
    known.set(key, next);
    void app.client.projectActions(ref).then((found) => {
      if (found.ok) next.actions = found.actions;
      else next.at = now - KEEP_MS + AGAIN_MS;
      app.redraw("data");
    });
  }
  return known.get(key)!.actions.map((action: ProjectAction): Action => ({
    id: `project.run.${action.id}`,
    name: `Run ${action.name}`,
    terms: [action.command, "project action", "script"],
    when: canOpen,
    run: () => runInTerminal(app, ref, action),
  }));
}
