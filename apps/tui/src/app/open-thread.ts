/** Opens the thread that was named on the command line, as soon as it is known. */
import type { App } from "./types.ts";

/** The row whose ID this is, or whose ID the link ends with. */
function find(app: App, wanted: string) {
  let text = wanted;
  try {
    text = decodeURIComponent(wanted);
  } catch {
    // Taken as it is.
  }
  const parts = new Set(text.split(/[/?#&=]/u));
  return app.overview().threads.find(({ ref }) => parts.has(ref.threadId)) ?? null;
}

export function openWhenKnown(app: App, wanted: string): void {
  const now = find(app, wanted);
  if (now) {
    app.openThread(now.ref);
    return;
  }
  let stop = () => {};
  stop = app.client.overview.subscribe(() => {
    const row = find(app, wanted);
    if (row) app.openThread(row.ref);
    else if (app.overview().freshness !== "live") return;
    else app.fail("No connected machine has this thread. ^K finds the others.");
    stop();
  });
}
