/** A reading page without a line: moves the bar over parts that come from outside. */
import {
  AT_START,
  drawReading,
  jump,
  markedIndex,
  type Measured,
  measureParts,
  type Part,
  type ReadingState,
  scrollBy,
  scrollTo,
  step,
  toEnd,
  topOf,
  toStart,
  turnPage,
} from "../ui/blocks/reading.ts";
import type { App, Moves, Page } from "./types.ts";

/** A part of the page and what it is about, for Enter, `m` and the keys. */
export interface Piece<About> {
  readonly part: Part;
  readonly about: About;
}
export interface Reader<About> {
  readonly about: () => About | null;
  readonly body: Page["body"];
  readonly moves: Moves;
  /** As if it began at this part. */
  readonly goTo: (key: string) => void;
}

const COPY_WIDTH = 80;

export function createReader<About>(
  app: App,
  options: {
    /** The same objects while nothing changed. */
    readonly pieces: () => ReadonlyArray<Piece<About>>;
    readonly enter: () => void;
    /** Where it begins, as soon as this part is there and unless somebody moved. */
    readonly start?: string | undefined;
    /** What `c` says it copied. */
    readonly copied: string;
  },
): Reader<About> {
  const { pieces, enter, copied } = options;
  let { start } = options;
  let state: ReadingState = AT_START;
  let all: Measured = measureParts([], COPY_WIDTH, 1);
  /** Until somebody moves, a part that goes away, such as `Loading`, leaves the bar to the first one. */
  let moved = false;
  const set = (next: ReadingState) => {
    moved = true;
    // The end is a place like any other: what comes in must not move what somebody reads.
    state = next.follow ? { ...scrollTo(next, all, topOf(next, all)), follow: false } : next;
    app.redraw();
  };
  return {
    goTo: (key) => {
      start = key;
      moved = false;
      app.redraw();
    },
    about: () => {
      const key = state.mark ?? all.parts[markedIndex(state, all)]?.block.key;
      return pieces().find(({ part }) => part.block.key === key)?.about ?? null;
    },
    body: (surface, view) => {
      const parts = pieces().map(({ part }) => part);
      all = measureParts(parts, surface.width, surface.height);
      const isGone = !parts.some(({ block }) => block.key === state.mark);
      if (state.mark === null || (isGone && !moved))
        state = { ...toStart(state, all), follow: false };
      else if (isGone)
        state = { ...state, mark: all.parts[markedIndex(state, all)]?.block.key ?? null };
      const at =
        moved || start === undefined ? -1 : parts.findIndex(({ block }) => block.key === start);
      // With its heading above it.
      if (at >= 0)
        state = { ...scrollTo(state, all, all.starts[at]! - 2), mark: start!, follow: false };
      return drawReading(surface, state, all, {
        focused: view.active,
        align: "top",
        onWheel: (rows) => set(scrollBy(state, all, rows)),
        onMark: (key) => {
          app.focusPage();
          const isSame = state.mark === key;
          set({ ...state, mark: key });
          if (isSame) enter();
        },
      });
    },
    moves: {
      step: (by) => set(step(state, all, by)),
      turn: (by) => set(turnPage(state, all, by)),
      edge: (to) => set(to === "start" ? toStart(state, all) : toEnd(state, all)),
      jump: (by) => set(jump(state, all, by)),
      enter,
      copy: () => {
        const part = all.parts[markedIndex(state, all)];
        if (!part) return;
        const lines = part.block.lines(COPY_WIDTH).map(({ spans, right = [] }) =>
          [...spans, ...right]
            .map((span) => span.text)
            .join("")
            .trim(),
        );
        app.copy(lines.join("\n"), copied);
      },
    },
  };
}
