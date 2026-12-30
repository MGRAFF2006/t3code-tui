import type { App } from "./types.ts";

/** What comes after a line that somebody else took: once it and every other sheet is gone. */
export function onceFree(app: App, run: () => void): void {
  let stop = () => {};
  // Awaited, so that it still belongs to the key it comes after.
  void new Promise<void>((resolve) => (stop = app.whenFree(resolve))).then(() => {
    stop();
    run();
  });
}
