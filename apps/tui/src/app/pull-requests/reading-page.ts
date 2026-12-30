/** The reading page of a pull request or an issue: moves the bar, writes in the line. What stands on it comes from outside. */
import {
  AT_START,
  drawReading,
  jump,
  markedIndex,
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
import { createFind, type Place } from "./find.ts";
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
  Pick<
    Page,
    "places" | "hints" | "body" | "status" | "line" | "moves" | "marked" | "back" | "words"
  >
>;
export interface ReadingPage<About> extends Reading {
  readonly about: () => About | null;
  /** Goes to the end as soon as something is added there: to what one just said. */
  readonly awaitEnd: () => void;
}

export function createReadingPage<About>(
  app: App,
  options: ReadingOptions<About>,
): ReadingPage<About> {
  const { place, pieces, writing, enterWords } = options;
  let state: ReadingState = AT_START;
  let all: Measured = measureParts([], 80, 1);
  let awaited: string | null = null;

  /** The end is a place like any other here: what comes in later must not move what somebody reads. */
  const still = (next: ReadingState): ReadingState =>
    next.follow ? { ...scrollTo(next, all, topOf(next, all)), follow: false } : next;
  const set = (next: ReadingState) => {
    state = still(next);
    app.redraw();
  };
  const find = createFind();
  const typing = () => (writing.target() ? writing.line() : find.line());
  /** A place out of sight comes with some rows before it, so it is clear where it stands. */
  const show = (found: Place | null) => {
    const part = found && all.parts[found.part];
    if (!found || !part) return;
    const marked = scrollTo({ ...state, mark: part.block.key }, all, topOf(state, all));
    const top = topOf(marked, all);
    const row = all.starts[found.part]! + found.row;
    const isSeen = row >= top && row < top + all.height;
    set(isSeen ? marked : scrollTo(marked, all, Math.max(0, row - Math.floor(all.height / 3))));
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
    if (find.line()) {
      show(find.step(all, 1));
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
    awaitEnd: () => {
      awaited = all.parts.at(-1)?.block.key ?? null;
    },
    places: () => (typing() ? [`${place}:write`, place, "write"] : [`${place}:read`, place]),
    marked: () => options.kinds(about()),
    hints: () => {
      const target = writing.target();
      if (target)
        return [
          { id: "page.enter", label: target.enter },
          { id: "page.back", label: "leave it" },
          ...(target.multiline === false ? [] : [{ keys: "^J", label: "new line" }]),
        ];
      if (find.line())
        return [
          { id: "page.enter", label: "next" },
          { keys: "↑↓", label: "previous, next" },
          { id: "page.back", label: "back" },
          { id: "page.other", label: "read from here" },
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
      all = measureParts(find.shown(parts.map(({ part }) => part)), width, height);
      if (state.mark === null) state = still(toStart(state, all));
      else if (!parts.some(({ part }) => part.block.key === state.mark))
        state = { ...state, mark: all.parts[markedIndex(state, all)]?.block.key ?? null };
      if (awaited !== null && all.parts.at(-1)?.block.key !== awaited) {
        awaited = null;
        state = still(toEnd(state, all));
      }
      return drawReading(surface, state, all, {
        focused: view.active && typing() === null,
        align: "top",
        onWheel: (rows) => set(scrollBy(state, all, rows)),
        onMark: (key) => {
          app.focusPage();
          writing.leave();
          find.leave();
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
      if (target) return { left: writing.heading(), right: [] };
      if (find.line()) return { left: [bold("Find"), quiet(`  ${find.words(all)}`)], right: [] };
      const right = options.loading() && pieces().length > 0 ? [quiet("Reading again")] : [];
      return { left: options.status(), right: width > 60 ? right : [] };
    },
    line: () => {
      const target = writing.target();
      const next = target ? null : options.answer();
      return {
        state: typing() ?? writing.line(),
        sends: target ? "posts this" : undefined,
        placeholder:
          target?.placeholder ??
          (find.line()
            ? "Text on this page"
            : next === null
              ? ""
              : writing.isBegun(next.key)
                ? "Tab to go on with what you began"
                : `Tab to ${next.enter}`),
        focused: typing() !== null,
        change: (line) => {
          if (target) writing.change(line);
          else if (find.change(line)) show(find.from(all, Math.max(0, markedIndex(state, all))));
        },
        focus: () => {
          if (typing() === null) write();
        },
      };
    },
    words: () => {
      const target = typing() ? null : options.answer();
      return (
        target && {
          key: "tab",
          says: (quoted) => `Tab writes ${quoted}`,
          take: (text) => {
            writing.begin(target);
            writing.add(text);
          },
        }
      );
    },
    moves: {
      step: (by) => {
        if (find.line()) show(find.step(all, by));
        else if (!writing.target()) set(step(state, all, by));
      },
      turn: (by) => set(turnPage(state, all, by)),
      edge: (to) => set(to === "start" ? toStart(state, all) : toEnd(state, all)),
      jump: (by) => set(jump(state, all, by)),
      enter,
      other: () => {
        if (writing.target()) writing.leave();
        else if (find.line()) find.leave();
        else write();
        app.redraw();
      },
      copy: () => options.copy(about()),
      find: () => {
        writing.leave();
        find.begin();
        app.redraw();
      },
    },
    back: () => {
      if (typing() === null) return false;
      writing.leave();
      find.leave();
      return true;
    },
  };
}
