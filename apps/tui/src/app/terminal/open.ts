import type { ProjectAction } from "../../client/areas/terminals/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";
import { lastId, newId } from "./known.ts";
import { createTerminalPage, type TerminalPage } from "./page.ts";

/** Opens a shell of the thread over the page that is open: the last one, unless it says which. */
export function openTerminal(app: App, ref: ThreadRef, id?: string): TerminalPage {
  const page = createTerminalPage(app, ref, { id: id ?? lastId(app, ref) });
  app.push(page);
  return page;
}

/** A shell of its own for the command, so that it does not land in what somebody is typing. */
export function runInTerminal(app: App, ref: ThreadRef, action: ProjectAction): void {
  app.push(createTerminalPage(app, ref, { id: newId(app, ref), action }));
}
