/** Where settings come from. A new source is one line here; the page and Ctrl+K show what it lists. */
import type { App } from "../types.ts";
import { terminalSource } from "./terminal.ts";
import type { Scope, Setting, Source } from "./types.ts";

const SOURCES: ReadonlyArray<Source> = [terminalSource];

export const scopesOf = (app: App): ReadonlyArray<Scope> =>
  SOURCES.flatMap((source) => source(app));

export const settingOf = (app: App, scope: string, id: string): Setting | null =>
  scopesOf(app)
    .find(({ key }) => key === scope)
    ?.settings()
    .find((setting) => setting.id === id) ?? null;
