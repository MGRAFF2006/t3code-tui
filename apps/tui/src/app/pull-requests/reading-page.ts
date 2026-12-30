/** The reading page of a pull request or an issue: moves the bar, writes in the line. What stands on it comes from outside. */
import {
  AT_START,
  drawReading,
  jump,
  markedIndex,
  markPart,
  type Measured,
  measureParts,
  type ReadingState,
  scrollBy,
  scrollTo,
  step,
  toEnd,
  topOf,
  toStart,
  turnPage,
} from "../../ui/blocks/reading.ts";
import { bold, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import type { Span } from "../../ui/types.ts";
import type { App, HintEntry, Page } from "../types.ts";
import type { Piece } from "./parts.ts";
import type { Target, Writing } from "./writing.ts";

export interface ReadingOptions<About> {
  /** `pull` or `issue`: the place of its keys and the kind of the page for `m`. */
  readonly place: string;
  readonly pieces: () => ReadonlyArray<Piece<About>>;
  /** In place of the parts while there are none. */
  readonly nothing: () => string;
  readonly writing: Writing;
  /** What Tab writes. null when nothing can be said here. */
  readonly answer: () => Target | null;
  readonly enter: (about: About) => void;
  /** What Enter does with it. null: nothing. */
  readonly enterWords: (about: About) => string | null;
  readonly kinds: (about: About | null) => ReadonlyArray<string>;
  readonly hints: ReadonlyArray<HintEntry>;
  readonly status: () => ReadonlyArray<Span>;
  readonly copy: (about: About | null) => void;
  readonly loading: () => boolean;
}

type Reading = Required<
  Pick<Page, "places" | "hints" | "body" | "status" | "line" | "moves" | "marked" | "back">
>;
export interface ReadingPage<About> extends Reading {
  readonly about: () => About | null;
  readonly toKey: (key: string) => void;
}

export function createReadingPage<About>(
  app: App,
  options: ReadingOptions<About>,
): ReadingPage<About> {
  const { place, pieces, writing, enterWords } = options;
  let state: ReadingState = AT_START;
  let all: Measured = measureParts([], 80, 1);

  const set = (next: ReadingState) => {
    // The end is a place like any other here: a new comment must not move what somebody reads.
    state = next.follow ? { ...scrollTo(next, all, topOf(next, all)), follow: false } : next;
    app.redraw();
  };
  const about = (): About | null => {
    const key = state.mark ?? all.parts[markedIndex(state, all)]?.block.key;
    return pieces().find(({ part }) => part.block.key === key)?.about ?? null;
  };
  const enter = () => {
    if (writing.target()) {
      void writing.send();
      return;
    }
    const now = about();
    if (now !== null) options.enter(now);
    app.redraw();
  };
  const write = () => {
    const target = options.answer();
    if (target) writing.begin(target);
    else app.fail("Nothing can be written here.");
  };

  return {
    about,
    toKey: (key) => {
      const index = all.parts.findIndex((part) => part.block.key === key);
      if (index >= 0) set(markPart(state, all, index));
    },
    places: () =>
      writing.target() ? [`${place}:write`, place, "write"] : [`${place}:read`, place],
    marked: () => options.kinds(about()),
    hints: () => {
      const target = writing.target();
      if (target)
        return [
          { id: "page.enter", label: target.enter },
          { id: "page.back", label: "leave it" },
          ...(target.multiline === false ? [] : [{ keys: "^J", label: "new line" }]),
        ];
      const now = about();
      const words = now === null ? null : enterWords(now);
      const [first, ...others] = options.hints;
      return [
        ...(first === undefined ? [] : [first]),
        ...(words === null ? [] : [{ id: "page.enter", label: words }]),
        ...others,
      ];
    },
    body: (surface, view) => {
      const { width, height } = surface;
      const parts = pieces();
      if (parts.length === 0) {
        const lines = paragraph(options.nothing(), width, { style: QUIET });
        lines.forEach((line, y) => surface.line(y + 1, line));
        return { above: 0, below: 0 };
      }
      all = measureParts(
        parts.map(({ part }) => part),
        width,
        height,
      );
      if (state.mark === null) state = toStart(state, all);
      else if (!parts.some(({ part }) => part.block.key === state.mark))
        state = { ...state, mark: all.parts[markedIndex(state, all)]?.block.key ?? null };
      return drawReading(surface, state, all, {
        focused: view.active && writing.target() === null,
        align: "top",
        onWheel: (rows) => set(scrollBy(state, all, rows)),
        onMark: (key) => {
          app.focusPage();
          writing.leave();
          const isSame = state.mark === key;
          set({ ...state, mark: key });
          // The first click only marks what is long. A line that opens something opens at once.
          const now = about();
          if (now !== null && (isSame || enterWords(now) === "open")) options.enter(now);
        },
      });
    },
    status: (width) => {
      const target = writing.target();
      if (target) return { left: [bold(target.label)], right: [] };
      const right = options.loading() && pieces().length > 0 ? [quiet("Reading again")] : [];
      return { left: options.status(), right: width > 60 ? right : [] };
    },
    line: () => {
      const target = writing.target();
      const next = target ? null : options.answer();
      return {
        state: writing.line(),
        placeholder:
          target?.placeholder ??
          (next === null
            ? ""
            : writing.isBegun(next.key)
              ? "Tab to go on with what you began"
              : `Tab to ${next.enter}`),
        focused: target !== null,
        change: writing.change,
        focus: () => {
          if (!writing.target()) write();
        },
      };
    },
    moves: {
      step: (by) => {
        if (!writing.target()) set(step(state, all, by));
      },
      turn: (by) => set(turnPage(state, all, by)),
      edge: (to) => set(to === "start" ? toStart(state, all) : toEnd(state, all)),
      jump: (by) => set(jump(state, all, by)),
      enter,
      other: () => {
        if (writing.target()) writing.leave();
        else write();
      },
      copy: () => options.copy(about()),
    },
    back: () => {
      if (!writing.target()) return false;
      writing.leave();
      return true;
    },
  };
}
