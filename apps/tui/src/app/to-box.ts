/** What a page puts into a message ends in its box, with the cursor behind it: whoever types on means the agent. */
import type { ThreadRef } from "../client/types.ts";
import type { App } from "./types.ts";

export function toBox(app: App, ref: ThreadRef, said: string): void {
  app.openThread(ref);
  app.say(said);
}

/** For what takes a moment, where somebody may have gone on. `isHere` is asked for before that. */
export function toBoxIfHere(
  app: App,
  ref: ThreadRef,
  said: string,
  isHere: ReturnType<App["here"]>,
): void {
  if (isHere(`${said.replace(/\.$/u, "")} to “${app.rowOf(ref)?.title ?? "its thread"}”.`))
    toBox(app, ref, said);
}
