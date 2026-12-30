/** For what was read once: a machine that comes back is asked again, or the page would go on saying that it is away. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { App } from "./types.ts";

export function whenBack(app: App, environmentId: EnvironmentId, run: () => void): () => void {
  const isThere = () =>
    app.overview().hosts.find((host) => host.environmentId === environmentId)?.phase ===
    "connected";
  let was = isThere();
  return app.client.overview.subscribe(() => {
    const is = isThere();
    const isBack = is && !was;
    was = is;
    if (isBack) run();
  });
}
