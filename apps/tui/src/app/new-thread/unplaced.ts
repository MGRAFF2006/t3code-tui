/** A new thread that is written before any project is known, such as in the first second after the very first start. */
import { isLooking } from "../connect/looking.ts";
import { halfWritten, NOWHERE } from "../half-written.ts";
import type { App } from "../types.ts";

const NAME = "new-thread-unplaced";

export const keepUnplaced = (app: App, text: string): void =>
  halfWritten(app, NOWHERE, NAME).set(text.trim() === "" ? "" : text);
export const unplaced = (app: App): string => halfWritten(app, NOWHERE, NAME).get();

/** A project can still turn up by itself. */
export function isFinding(app: App): boolean {
  const { hosts, projects, freshness } = app.overview();
  if (projects.some(({ scratch, archived }) => !scratch && !archived)) return false;
  const isComing = hosts.some(({ phase }) => phase !== "offline" && phase !== "blocked");
  return isLooking(app) || (freshness !== "live" && isComing);
}

/** What stands in place of the project while there is none. */
export function noProject(app: App): readonly [value: string, about: string] {
  const { hosts } = app.overview();
  if (isFinding(app))
    return hosts.length === 0
      ? ["looking for T3 Code on this computer", ""]
      : ["looking for your projects", ""];
  return hosts.some(({ phase }) => phase === "connected")
    ? ["none yet", "Enter adds one"]
    : ["none yet", "not connected to T3 Code, Enter leads there"];
}
