/** Where the bar of the thread list goes by itself: to the first thread at the start, along to a thread opened elsewhere, to a row that comes later. */
import {
  type Arranged,
  LIST_START,
  type ListState,
  markKey,
  reconcile,
} from "../../ui/blocks/list.ts";
import type { App } from "../types.ts";

/** The threads of a machine come one after the other. So long the bar stays on whichever is the first. */
const ARRIVE_MS = 3_000;

export interface Arrival {
  /** The person moved the bar. Nothing takes it away from there. */
  readonly moved: () => void;
  /** The open thread is known, so the bar does not go back to it. */
  readonly follow: () => void;
  /** Marks this row as soon as it is there. */
  readonly want: (key: string) => void;
  /** The bar was put on the thread that was just opened. */
  readonly went: () => void;
  /** Asked before the rows are fitted: whether the bar stands where the first rows led it. */
  readonly isLed: (mark: string | null) => boolean;
  /** The thread beside the list has no row yet, and the bar is still at the one before. */
  readonly isBehind: (mark: string | null) => boolean;
  readonly place: (
    state: ListState,
    at: {
      readonly list: Arranged;
      readonly height: number;
      readonly isLed: boolean;
      /** The first rows, which lead to where something may be. null: the list has threads. */
      readonly first: (() => string | null) | null;
      /** The closed part or group a thread is in. */
      readonly behind: (key: string) => string | null;
    },
  ) => ListState;
}

export function createArrival(app: App): Arrival {
  let wanted: string | null = null;
  let followed: string | null = null;
  let led: string | null = null;
  let wasFirst = false;
  /** Until then nobody moved it, and it begins at the top. null: no thread was there yet. */
  let until: number | null = null;
  const follow = () => {
    followed = app.openKey();
  };
  return {
    follow,
    moved: () => {
      follow();
      led = null;
      // Before there was a thread nobody can have meant one.
      if (until !== null) until = -Infinity;
    },
    went: () => {
      wanted = null;
      led = null;
      until = -Infinity;
    },
    want: (key) => {
      wanted = key;
      until = -Infinity;
    },
    isLed: (mark) => led !== null && mark === led,
    isBehind: (mark) => {
      const beside = app.openKey();
      return (
        beside !== null &&
        beside !== followed &&
        beside !== mark &&
        !app.overview().threads.some(({ key }) => key === beside)
      );
    },
    place: (before, { list, height, isLed, first, behind }) => {
      let state = before;
      /** Whether the bar is there now, or on the closed part it is in. */
      const reach = (key: string) => {
        const at = behind(key) ?? key;
        state = markKey(state, list, height, at);
        return state.mark === at;
      };
      // The bar is where Enter leads to the work, also when that is known a moment later, until the person moves it.
      if (first && (!wasFirst || isLed)) wanted = led = first();
      // The work is there: it begins as the list always does.
      if (!first && wasFirst) until = null;
      wasFirst = first !== null;
      const hasThreads = list.body.some((item) => item?.kind === "row");
      if (!first && hasThreads && app.openKey() === null) {
        until ??= app.clock.now() + ARRIVE_MS;
        if (app.clock.now() < until) state = reconcile(LIST_START, list, height);
      }
      if (wanted !== null && reach(wanted)) wanted = null;
      // The mark goes along to a thread opened from elsewhere, so that Esc comes back to its row.
      const beside = app.openKey();
      if (beside !== null) until = -Infinity;
      if (beside !== followed) {
        // A thread that was just started can be open before its row is here.
        if (beside === null || reach(beside)) followed = beside;
      }
      return state;
    },
  };
}
