/** For a question that comes by itself: it hides a part of the list, and a key meant for something else must not answer it. */
import { waiting } from "./threads/state.ts";
import type { App } from "./types.ts";

/** So long nobody typed and nothing was said. */
const CALM_MS = 5_000;

/** Runs once, in a calm moment in the list while nothing there needs the person. `is` null: it is over, and never runs. */
export function whenCalm(app: App, is: () => boolean | null, run: () => void): void {
  let stop = () => {};
  let isTimed = false;
  let isOver = false;
  let since: number | null = null;
  const end = () => {
    isOver = true;
    stop();
  };
  const look = () => {
    if (isOver) return;
    const now = is();
    if (now === null) return end();
    since = now ? (since ?? app.clock.now()) : null;
    // Until then a change of the list looks again.
    if (since === null || isTimed) return;
    const calm = Math.min(app.calmFor(), app.clock.now() - since);
    if (
      calm >= CALM_MS &&
      app.isFree() &&
      app.page().key === "threads" &&
      app.overview().threads.length > 0 &&
      waiting(app.overview()).length === 0
    ) {
      end();
      app.anyway(run);
      return;
    }
    isTimed = true;
    app.clock.later(Math.max(1_000, CALM_MS - calm), () => {
      isTimed = false;
      look();
    });
  };
  stop = app.client.overview.subscribe(look);
  look();
}
