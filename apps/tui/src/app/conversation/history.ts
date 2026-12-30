/** Older turns of a long thread come from the machine a page at a time, when somebody comes near the start of what is here. */
import type { ThreadHandle } from "../../client/types.ts";
import type { App } from "../types.ts";
import type { Reader } from "./reader.ts";

export interface History {
  readonly load: () => void;
  /** To the first message of all, however many pages that takes. Any key ends it. */
  readonly toStart: () => void;
  readonly stay: () => void;
  readonly drawn: () => void;
}

export function createHistory(app: App, handle: ThreadHandle, reader: () => Reader): History {
  let goesOn = false;
  /** The state says so a moment later. */
  let isAsked = false;
  const load = () => {
    const { hasEarlier, loadingEarlier } = handle.get();
    if (isAsked || !hasEarlier || loadingEarlier || !reader().nearStart()) return;
    isAsked = true;
    void app
      .act(() => handle.loadEarlier())
      .then((done) => {
        isAsked = false;
        if (!done) goesOn = false;
      });
  };
  return {
    load,
    toStart: () => {
      goesOn = handle.get().hasEarlier;
      reader().edge("start");
    },
    stay: () => {
      goesOn = false;
    },
    drawn: () => {
      if (!goesOn || isAsked || handle.get().loadingEarlier) return;
      goesOn = handle.get().hasEarlier;
      reader().edge("start");
    },
  };
}
