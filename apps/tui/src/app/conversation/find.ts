/** Finds text in the thread. What is loaded first; older pages are fetched when somebody looks further back. */
import type { Entry, ThreadHandle } from "../../client/types.ts";
import type { Item } from "./arrange.ts";

export interface Find {
  readonly set: (query: string) => void;
  readonly query: () => string;
  /** The entry that is shown now. */
  readonly at: () => string | null;
  /** `older` is up in the conversation. Goes on in older pages when the loaded ones have no more. */
  readonly go: (to: "older" | "newer") => void;
  readonly words: () => string;
  /** Keeps a look at the thread, which grows while somebody searches. */
  readonly update: (items: ReadonlyArray<Item>) => void;
  readonly start: (from: string | null) => void;
  readonly stop: () => void;
}

/** What can be found in an entry: the same words that stand on the screen. */
export function wordsOf(entry: Entry): string {
  switch (entry.kind) {
    case "message":
    case "queued":
    case "unconfirmed":
    case "thought":
    case "notice":
      return entry.text;
    case "error":
      return `${entry.text}\n${entry.hint ?? ""}`;
    case "tasks":
      return entry.tasks.map(({ text }) => text).join("\n");
    case "plan":
      return entry.title;
    case "changes":
      return "";
    default:
      return entry.label;
  }
}

export function createFind(
  handle: Pick<ThreadHandle, "get" | "loadEarlier">,
  host: { readonly show: (key: string) => void; readonly redraw: () => void },
): Find {
  let query = "";
  let matches: ReadonlyArray<string> = [];
  let items: ReadonlyArray<Item> = [];
  let at: string | null = null;
  let from: string | null = null;
  /** Older pages are on their way until one brings a match before the first one known. */
  let further: { readonly first: string | undefined; readonly loading: boolean } | null = null;
  let active = false;

  const search = () => {
    const wanted = query.trim().toLowerCase();
    matches =
      wanted === ""
        ? []
        : items.flatMap((item) =>
            "entry" in item && wordsOf(item.entry).toLowerCase().includes(wanted) ? [item.key] : [],
          );
  };
  const show = (key: string | undefined) => {
    if (key === undefined) return;
    at = key;
    host.show(key);
  };
  /** The nearest match at or above the place where the search began. */
  const nearest = () => {
    if (from === null) return matches.at(-1);
    const keys = items.map(({ key }) => key);
    const start = keys.indexOf(from);
    return matches.findLast((key) => keys.indexOf(key) <= start) ?? matches[0];
  };

  const shown = () => further !== null && matches[0] !== further.first;
  const lookOn = () => {
    if (further === null || further.loading) return;
    if (shown()) {
      const { first } = further;
      further = null;
      const known = first === undefined ? matches.length : matches.indexOf(first);
      show(matches[known - 1]);
    } else if (!active || !handle.get().hasEarlier) further = null;
    else {
      const mine = { ...further, loading: true };
      further = mine;
      void handle.loadEarlier().then((loaded) => {
        if (further !== mine) return;
        further = loaded.ok ? { ...mine, loading: false } : null;
        lookOn();
      });
    }
    host.redraw();
  };
  const lookFurther = () => {
    further ??= { first: matches[0], loading: false };
    lookOn();
  };

  return {
    query: () => query,
    at: () => at,
    set: (next) => {
      query = next;
      further = null;
      search();
      at = null;
      show(nearest());
      if (matches.length === 0 && query.trim().length > 2) lookFurther();
      host.redraw();
    },
    go: (to) => {
      if (query.trim() === "") return;
      const index = at === null ? matches.length : matches.indexOf(at);
      const next = index + (to === "older" ? -1 : 1);
      if (next < 0 && handle.get().hasEarlier) lookFurther();
      // After the last one it begins again.
      else show(matches[(next + matches.length) % Math.max(1, matches.length)]);
    },
    words: () => {
      if (query.trim() === "") return "";
      const index = at === null ? -1 : matches.indexOf(at);
      const place =
        matches.length === 0 ? "nothing yet" : `${Math.max(0, index) + 1} of ${matches.length}`;
      if (further !== null) return `${place}, looking further back`;
      if (matches.length === 0) return "nothing";
      return handle.get().hasEarlier ? `${place}, older ones follow` : place;
    },
    update: (next) => {
      if (!active) {
        items = next;
        return;
      }
      if (next !== items) {
        items = next;
        search();
      }
      if (further !== null && shown()) {
        further = { ...further, loading: false };
        lookOn();
      }
    },
    start: (key) => {
      active = true;
      from = key;
      at = null;
      query = "";
      matches = [];
    },
    stop: () => {
      active = false;
      further = null;
      query = "";
    },
  };
}
