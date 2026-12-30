import type { App } from "../types.ts";

/** At the prompt nothing is lost. A command that runs is. */
export function askToEnd(app: App, name: string, running: boolean, run: () => void): void {
  if (running)
    app.open({
      kind: "choose",
      title: `Close terminal “${name}”?`,
      text: "What runs in it is ended.",
      answers: [
        { key: "y", label: "Close it", run },
        { key: "n", label: "Keep it", run: () => {} },
      ],
    });
  else run();
}
