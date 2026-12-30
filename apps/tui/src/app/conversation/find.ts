/** Finds text in the thread. What is loaded first; older pages are fetched when somebody looks further back. */
import type { ThreadHandle } from "../../client/types.ts";
import type { Place } from "./found.ts";

export interface Find {
  readonly set: (query: string) => void;
  readonly query: () => string;
  /** `older` is up in the conversation. Goes on in older pages when the loaded ones have no more. */
  readonly go: (to: "older" | "newer") => void;
  readonly words: () => string;
  /** The thread changed while somebody searches in it. */
  readonly update: () => void;
  /** Looks upwards from this block first. */
  readonly start: (from: string | null) => void;
  readonly stop: () => void;
  /** The place that is shown now. */
  readonly at: () => Place | null;
}

const sameAs = (one: Place | null) => (other: Place) =>
  one !== null && one.key === other.key && one.nth === other.nth;

/** Shorter words would load a whole thread for nothing. */
const LEAST_LETTERS = 3;

export function createFind(
  handle: Pick<ThreadHandle, "get" | "loadEarlier">,
  host: {
    /** All places of these words in what is drawn, from top to bottom. */
    readonly search: (query: string) => ReadonlyArray<Place>;
    /** Whether the first block stands above the second, or is the same. */
    readonly isAbove: (key: string, other: string) => boolean;
    readonly show: (place: Place) => void;
    readonly redraw: () => void;
  },
): Find {
  let query = "";
  let places: ReadonlyArray<Place> = [];
  let at: Place | null = null;
  let from: string | null = null;
  let active = false;
  /** Older pages are on their way until one brings a match before the first one known. */
  let further: { readonly first: Place | null; readonly loading: boolean } | null = null;

  const show = (place: Place | undefined) => {
    if (place === undefined) return;
    at = place;
    host.show(place);
  };
  const nearest = () => {
    const start = from;
    if (start === null) return places.at(-1);
    return places.findLast(({ key }) => host.isAbove(key, start)) ?? places[0];
  };

  const lookOn = () => {
    if (further === null || further.loading) return;
    const { first } = further;
    places = host.search(query);
    const known = first === null ? places.length : places.findIndex(sameAs(first));
    if (known > 0) {
      further = null;
      show(places[known - 1]);
    } else if (!active || !handle.get().hasEarlier) further = null;
    else {
      const mine = { first, loading: true };
      further = mine;
      void handle.loadEarlier().then((loaded) => {
        if (further !== mine) return;
        further = loaded.ok ? { first, loading: false } : null;
        lookOn();
      });
    }
    host.redraw();
  };
  const lookFurther = () => {
    further ??= { first: places[0] ?? null, loading: false };
    lookOn();
  };

  return {
    query: () => query,
    at: () => at,
    set: (next) => {
      query = next;
      further = null;
      places = host.search(query);
      at = null;
      show(nearest());
      if (places.length === 0 && query.trim().length >= LEAST_LETTERS) lookFurther();
      host.redraw();
    },
    go: (to) => {
      if (query.trim() === "") return;
      const index = at === null ? places.length : places.findIndex(sameAs(at));
      const next = index + (to === "older" ? -1 : 1);
      if (next < 0 && handle.get().hasEarlier) lookFurther();
      // After the last one it begins again.
      else show(places[(next + places.length) % Math.max(1, places.length)]);
    },
    words: () => {
      if (query.trim() === "") return "";
      const place =
        places.length === 0
          ? further === null
            ? "nothing"
            : ""
          : `${Math.max(0, places.findIndex(sameAs(at))) + 1} of ${places.length}`;
      if (further !== null) return `${place}${place === "" ? "" : ", "}looking further back`;
      return places.length > 0 && handle.get().hasEarlier ? `${place}, more further back` : place;
    },
    update: () => {
      if (!active || query.trim() === "") return;
      places = host.search(query);
      if (further !== null) {
        further = { ...further, loading: false };
        lookOn();
      }
    },
    start: (key) => {
      active = true;
      from = key;
      at = null;
      query = "";
      places = [];
    },
    stop: () => {
      active = false;
      further = null;
      query = "";
    },
  };
}
