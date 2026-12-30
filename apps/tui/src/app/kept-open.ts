/** What a machine tells about itself. It stays open once it was looked at, so that its page is there at once the next time. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { App } from "./types.ts";

export function keptOpen<Live extends { subscribe(listener: () => void): () => void }>(
  open: (app: App, environmentId: EnvironmentId) => Live,
): (app: App, environmentId: EnvironmentId) => Live {
  const opened = new WeakMap<App, Map<EnvironmentId, Live>>();
  return (app, environmentId) => {
    const all = opened.get(app) ?? new Map<EnvironmentId, Live>();
    opened.set(app, all);
    const known = all.get(environmentId);
    if (known) return known;
    const live = open(app, environmentId);
    live.subscribe(() => app.redraw("data"));
    all.set(environmentId, live);
    return live;
  };
}
