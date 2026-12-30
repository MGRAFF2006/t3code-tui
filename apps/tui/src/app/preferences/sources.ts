/** Where settings come from. A new source is one line here; the page and Ctrl+K show what it lists. */
import type { App } from "../types.ts";
import { machineSource } from "./machines.ts";
import { terminalSource } from "./terminal.ts";
import type { Scope, Source } from "./types.ts";

const SOURCES: ReadonlyArray<Source> = [terminalSource, machineSource];

export const scopesOf = (app: App): ReadonlyArray<Scope> =>
  SOURCES.flatMap((source) => source(app));
