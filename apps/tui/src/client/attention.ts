/**
 * Tells the machines that somebody is there. Without it T3 stops what it does in the background for a client: it no
 * longer fetches to see how a branch stands, asks for limits, updates pull requests or looks for dev servers.
 */
import { BackgroundActivity } from "@t3tools/client-runtime/rpc";
import * as Effect from "effect/Effect";
import * as SecureRandom from "effect/crypto/SecureRandom";

export interface Attention {
  readonly set: (active: boolean) => void;
  readonly activity: ReturnType<typeof watchedBy>;
}

const watchedBy = (appState: BackgroundActivity.AppStateSource) =>
  BackgroundActivity.makeBackgroundActivity({
    clientKind: "unknown",
    // Two of these clients on one computer are two that may be looked at.
    clientId: SecureRandom.SecureRandom.pipe(
      Effect.flatMap((random) => random.uuidV4()),
      Effect.map((id) => `terminal-${id}`),
    ),
    appState,
  });

/** Active until the terminal says otherwise, because not every terminal says it. */
export function createAttention(): Attention {
  let state = "active";
  const listeners = new Set<(state: string) => void>();
  return {
    set: (active) => {
      const next = active ? "active" : "background";
      if (next === state) return;
      state = next;
      for (const listener of listeners) listener(next);
    },
    activity: watchedBy({
      current: () => state,
      onChange: (listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    }),
  };
}
