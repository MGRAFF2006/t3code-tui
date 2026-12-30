/** What the program does by itself when machines come, go or have something to say. */
import type { T3Client } from "../../client/types.ts";
import type { Page } from "../types.ts";

export function followMachines(host: {
  readonly client: Pick<T3Client, "overview">;
  readonly pages: () => ReadonlyArray<Page>;
  readonly leave: (page: Page) => void;
  /** A machine that was away is there again. */
  readonly back: (label: string) => void;
  /** Said once nothing else stands there. */
  readonly whenQuiet: (text: string) => void;
  /** After each change of anything. */
  readonly changed: () => void;
}): () => void {
  const { overview } = host.client;
  const lost = new Set<string>();
  /** What each machine said last. */
  const told = new Map<string, string>();
  let known = new Set<string>();
  /** A thread of a machine that was removed here would stay open and say that it loads. */
  const leaveGone = () => {
    const { hosts, freshness } = overview.get();
    if (freshness !== "live") return;
    const now = new Set<string>(hosts.map(({ environmentId }) => environmentId));
    const before = known;
    // Known first, because closing a page can change the overview again.
    known = now;
    for (const page of host.pages()) {
      const id = page.thread?.()?.environmentId;
      if (id !== undefined && before.has(id) && !now.has(id)) host.leave(page);
    }
  };
  leaveGone();
  return overview.subscribe(() => {
    leaveGone();
    for (const { environmentId, label, phase, notice } of overview.get().hosts) {
      if (phase === "reconnecting") lost.add(environmentId);
      else if (phase === "connected" && lost.delete(environmentId)) host.back(label);
      if (notice !== null && told.get(environmentId) !== notice) {
        told.set(environmentId, notice);
        host.whenQuiet(notice);
      }
    }
    host.changed();
  });
}
