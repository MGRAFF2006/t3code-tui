import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { emptyThread } from "../../empty-thread.ts";
import { createSignal } from "../../signal.ts";
import type { OpenThread, ThreadHandle } from "../../types.ts";
import type { LinkedArea } from "./types.ts";

/** Shows the first thread of the machine that holds the link, under another name and only to read. */
export const fakeLinked = (
  someThread: (through: EnvironmentId) => ThreadHandle | null,
): LinkedArea => ({
  openLinked: (through, target) => {
    const thread = someThread(through);
    const read = (): OpenThread =>
      thread === null
        ? {
            ...emptyThread(target, undefined),
            deliveries: [],
            loading: false,
            problem: "homelab is no longer linked. Link it again in Settings, Connections.",
          }
        : {
            ...thread.get(),
            ref: target,
            title: "Rotate the backups",
            requests: [],
            childRequests: [],
            deliveries: [],
            webUrl: null,
          };
    const state = createSignal(read());
    const stop = thread?.subscribe(() => state.set(read()));
    return {
      get: state.get,
      subscribe: state.subscribe,
      toggle: (key) => thread?.toggle(key),
      loadEarlier: async () =>
        thread?.loadEarlier() ?? { ok: false, message: "There is nothing earlier to load." },
      detail: async (key) => thread?.detail(key) ?? null,
      close: () => {
        stop?.();
        thread?.close();
      },
    };
  },
});
