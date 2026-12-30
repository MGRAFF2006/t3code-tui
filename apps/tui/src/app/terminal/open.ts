import type { ProjectAction } from "../../client/areas/terminals/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import { refused } from "../rights.ts";
import type { App } from "../types.ts";
import { lastId, newId } from "./known.ts";
import { createTerminalPage } from "./page.ts";

/** Opens a shell of the thread over the page that is open: the last one, unless it says which. */
export function openTerminal(app: App, ref: ThreadRef, id?: string): void {
  if (refused(app, ref.environmentId, "terminal:operate")) return;
  app.push(createTerminalPage(app, ref, { id: id ?? lastId(app, ref) }));
}

/** A shell of its own for the command, so that it does not land in what somebody is typing. */
export function runInTerminal(app: App, ref: ThreadRef, action: ProjectAction): void {
  if (refused(app, ref.environmentId, "terminal:operate")) return;
  app.push(createTerminalPage(app, ref, { id: newId(app, ref), action }));
}
