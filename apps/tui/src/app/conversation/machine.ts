/** The machine of the thread: whether it is there, since when it is not, and when it came back. */
import type { Host, ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";

const BACK_MS = 4_000;

export interface Machine {
  readonly host: () => Host | null;
  readonly away: () => boolean;
  /** The last moment it was there. null while it is. */
  readonly awaySince: () => number | null;
  readonly backAt: () => number | null;
  /** After every change of the overview. */
  readonly look: () => void;
}

export function createMachine(app: App, ref: ThreadRef, changed: () => void): Machine {
  const { clock } = app;
  let backAt: number | null = null;
  let wasAway = false;
  /** When this page first saw it gone, if the client does not know better. */
  let goneAt: number | null = null;
  const host = () =>
    app.overview().hosts.find((each) => each.environmentId === ref.environmentId) ?? null;
  const away = () => {
    const now = host();
    return now !== null && now.phase !== "connected";
  };
  return {
    host,
    away,
    awaySince: () => {
      if (!away()) {
        goneAt = null;
        return null;
      }
      goneAt ??= clock.now();
      return host()?.lastContact ?? goneAt;
    },
    backAt: () => backAt,
    look: () => {
      const phase = host()?.phase;
      if (phase === "connected" && wasAway) {
        wasAway = false;
        backAt = clock.now();
        clock.later(BACK_MS, changed);
      } else if (phase === "reconnecting" || phase === "offline") wasAway = true;
    },
  };
}
