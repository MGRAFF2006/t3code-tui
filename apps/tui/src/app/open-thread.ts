/** Opens the thread that was named on the command line, as soon as it is known. */
import { isPromptLink, openPromptLink } from "./prompt-links/open.ts";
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
  if (isPromptLink(wanted)) return openLinkWhenConnected(app, wanted);
  let stop = () => {};
  const look = () => {
    const row = find(app, wanted);
    if (!row && app.overview().freshness !== "live") return;
    // Opening it changes the overview, which would call this again without end.
    stop();
    if (row) app.openThread(row.ref);
    else app.fail("No connected machine has this thread. ^K finds the others.");
  };
  stop = app.client.overview.subscribe(look);
  look();
}

/** The projects have to be there first, or none would have the repository. */
function openLinkWhenConnected(app: App, link: string): void {
  let stop = () => {};
  const look = () => {
    if (app.overview().freshness !== "live") return;
    stop();
    void openPromptLink(app, link);
  };
  stop = app.client.overview.subscribe(look);
  look();
}
