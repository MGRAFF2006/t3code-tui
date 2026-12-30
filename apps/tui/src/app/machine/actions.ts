import { openSetting } from "../preferences/actions.ts";
import { OPEN_ALREADY } from "../open-already.ts";
import { needing } from "../rights.ts";
import type { Action, App } from "../types.ts";
import { createDiagnosticsPage, type DiagnosticsPage, stopProcess } from "./diagnostics.ts";
import type { MachinePage } from "./page.ts";
import { cleanUp, createStoragePage, reclaim, type StoragePage } from "./storage.ts";
import { targetMachine } from "./target.ts";

const at = <P>(app: App, place: string): P | null => {
  const page = app.page();
  return page.places().includes(place) ? (page as P) : null;
};
const pageOf = (app: App) => at<MachinePage<unknown, unknown>>(app, "machine");
const diagnosticsOf = (app: App) => at<DiagnosticsPage>(app, "diagnostics");
const storageOf = (app: App) => at<StoragePage>(app, "storage");
const NONE = "No machine is connected.";

/** Also in `m` on a machine of the list. */
const opener = (
  place: string,
  name: string,
  terms: ReadonlyArray<string>,
  open: (app: App, id: NonNullable<ReturnType<typeof targetMachine>>) => void,
): Action => ({
  id: `${place}.open`,
  name,
  terms,
  on: "machine",
  when: (app) => (at(app, place) !== null ? OPEN_ALREADY : targetMachine(app) !== null || NONE),
  run: (app) => {
    const id = targetMachine(app);
    if (id !== null) open(app, id);
  },
});

export const machineActions: ReadonlyArray<Action> = needing(
  {
    "process.stop": "environment:maintain",
    "storage.cleanUp": "settings:write",
    "storage.reclaim": "environment:maintain",
  },
  [
    opener(
      "diagnostics",
      "Diagnostics",
      ["processes", "health", "memory", "load", "log", "errors", "report"],
      (app, id) => app.push(createDiagnosticsPage(app, id)),
    ),
    opener("storage", "Storage", ["disk", "space", "cleanup", "database", "worktrees"], (app, id) =>
      app.push(createStoragePage(app, id)),
    ),
    {
      id: "machine.switch",
      name: "The same of another machine",
      keys: ["o"],
      asksAtOnce: true,
      where: ["machine"],
      on: "diagnostics",
      hint: "machine",
      help: "the same of another machine",
      when: (app) => pageOf(app)?.canSwitch() === true,
      run: (app) => pageOf(app)?.switchMachine(),
    },
    {
      id: "process.stop",
      name: "Stop this program",
      terms: ["kill", "end", "process"],
      keys: ["x"],
      where: ["diagnostics"],
      on: "process",
      hint: "stop",
      help: "stop the marked program",
      when: (app) => {
        const about = diagnosticsOf(app)?.about();
        if (about?.kind !== "process") return false;
        return about.process.canSignal || "This client may not stop programs there.";
      },
      run: (app) => {
        const page = diagnosticsOf(app);
        if (page) stopProcess(app, page);
      },
    },
    {
      id: "diagnostics.copy",
      name: "Copy a report",
      terms: ["bug", "support"],
      keys: ["c"],
      where: ["diagnostics"],
      on: "diagnostics",
      hint: "copy",
      help: "copy a report without secrets",
      when: (app) => diagnosticsOf(app) !== null,
      run: (app) => diagnosticsOf(app)?.moves?.copy?.(),
    },
    {
      id: "diagnostics.refresh",
      name: "Read it again",
      terms: ["refresh", "reload"],
      on: "diagnostics",
      where: ["diagnostics"],
      when: (app) => diagnosticsOf(app) !== null,
      run: (app) => {
        const page = diagnosticsOf(app);
        if (page)
          void app.act(() => page.live().refresh(), { say: "Read again.", busy: "Reading" });
      },
    },
    {
      id: "storage.cleanUp",
      name: "Clean up now",
      terms: ["delete", "worktrees", "logs"],
      on: "storage",
      where: ["storage"],
      when: (app) => {
        const page = storageOf(app);
        return page !== null && (page.live().get().cannotCleanUp ?? true);
      },
      run: (app) => {
        const page = storageOf(app);
        if (page) cleanUp(app, page);
      },
    },
    {
      id: "storage.reclaim",
      name: "Make the database smaller",
      terms: ["reclaim", "compact", "vacuum"],
      on: "storage",
      where: ["storage"],
      when: (app) => {
        const database = storageOf(app)?.live().get().database;
        if (!database) return false;
        return database.canReclaim || (database.why ?? "There is nothing to give back.");
      },
      run: (app) => {
        const page = storageOf(app);
        if (page) reclaim(app, page);
      },
    },
    {
      id: "storage.command",
      name: "Copy the command that does it by hand",
      terms: ["reclaim", "compact"],
      on: "storage",
      where: ["storage"],
      when: (app) => {
        const database = storageOf(app)?.live().get().database;
        return database?.command != null && database.reclaimable > 0;
      },
      run: (app) => {
        const command = storageOf(app)?.live().get().database?.command;
        if (command) app.copy(command, "Command");
      },
    },
    {
      id: "storage.rules",
      name: "What is cleaned up, and when",
      terms: ["settings", "rules", "days"],
      on: "storage",
      where: ["storage"],
      when: (app) => storageOf(app) !== null,
      run: (app) => {
        const id = storageOf(app)?.host()?.environmentId;
        if (id) openSetting(app, `machine:${id}`, "storageCleanup.worktreeOnDelete");
      },
    },
  ],
  (app) => pageOf(app)?.host()?.environmentId,
);
