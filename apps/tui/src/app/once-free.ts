import type { App } from "./types.ts";

/** What comes after a line that somebody else took: once it and every other sheet is gone. */
export function onceFree(app: App, run: () => void): void {
  const stop = app.whenFree(() => {
    stop();
    run();
  });
}
