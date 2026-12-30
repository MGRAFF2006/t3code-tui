/** A new thread that is written before any project is known, such as in the first second after the very first start. */
import { isLooking } from "../connect/looking.ts";
import type { App } from "../types.ts";

const NAME = "new-thread-unplaced";

export const keepUnplaced = (app: App, text: string): void => {
  const problem = app.kept.write(NAME, text.trim() === "" ? null : text);
  if (problem !== null) app.fail(problem);
};
export const unplaced = (app: App): string => app.kept.read(NAME) ?? "";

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
    : ["none yet", "T3 Code is not connected, Enter leads there"];
}
