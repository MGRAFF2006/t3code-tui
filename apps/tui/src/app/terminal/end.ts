import type { App } from "../types.ts";

/**
 * Asks every time, as T3's own apps do. T3 finds out by the list of processes whether a command runs, once a second at
 * best and once a minute on a busy machine, so "at the prompt" is no promise. A setting can leave the question out.
 */
export function askToEnd(app: App, name: string, running: boolean, run: () => void): void {
  if (!app.settings().askBefore.includes("closeTerminal")) {
    run();
    return;
  }
  app.open({
    kind: "choose",
    title: `Close terminal “${name}”?`,
    text: running
      ? "What runs in it is ended, and its text is gone."
      : "T3 Code sees nothing running in it, but it can be a minute late. Its text is gone then.",
    answers: [
      { key: "y", label: "Close it", run },
      { key: "n", label: "Keep it", run: () => {} },
    ],
  });
}
