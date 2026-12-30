/** Where somebody reads: the bar, the scroll and what keeps both still while the thread changes. */
import {
  AT_END,
  drawReading,
  jump,
  markedIndex,
  type Measured,
  measureParts,
  type ReadingState,
  scrollBy,
  scrollTo,
  type Seen,
  step,
  toEnd,
  topOf,
  toStart,
  turnPage,
} from "../../ui/blocks/reading.ts";
import { icon } from "../../ui/icons.ts";
import { measure } from "../../ui/text/cells.ts";
import type { Surface } from "../../ui/types.ts";
import type { Item } from "./arrange.ts";
import type { ItemPart } from "./parts.ts";

export interface Reader {
  readonly marked: () => Item | null;
  readonly step: (by: 1 | -1) => void;
  readonly turn: (by: 1 | -1) => void;
  readonly edge: (to: "start" | "end") => void;
  readonly jump: (by: 1 | -1) => void;
  readonly toEnd: () => void;
  /** Shows this item near the top and puts the bar on it. */
  readonly show: (key: string, mark?: string) => void;
  readonly mark: (key: string) => void;
  readonly follows: () => boolean;
  /** Less than a screen is left above. */
  readonly nearStart: () => boolean;
  readonly draw: (
    surface: Surface,
    parts: ReadonlyArray<ItemPart>,
    options: {
      readonly focused: boolean;
      readonly find: string;
      readonly onMark: (key: string) => void;
    },
  ) => Seen;
}

const KEEPS_ABOVE = 2;

export function createReader(changed: () => void): Reader {
  let state: ReadingState = AT_END;
  let all: Measured = measureParts([], 80, 1);
  let parts: ReadonlyArray<ItemPart> = [];
  /** Keys in the order of the last frame, to find a place again when an item is gone. */
  let order: ReadonlyArray<string> = [];
  let wanted: { readonly key: string; readonly mark: string } | null = null;

  const set = (next: ReadingState) => {
    state = next;
    changed();
  };
  const partAt = (key: string | null | undefined) =>
    key == null ? -1 : parts.findIndex((part) => part.block.key === key);

  /**
   * An item that was folded away or changed its key leaves its place to the one that now follows the same neighbour,
   * if that is of its kind, else to the neighbour itself.
   */
  const heir = (key: string, before: ReadonlyMap<string, Item>): string | null => {
    const { kind } = before.get(key) ?? {};
    for (let at = order.indexOf(key) - 1; at >= 0; at -= 1) {
      const index = partAt(order[at]);
      if (index < 0) continue;
      const next = parts[index + 1];
      const sameKind = next?.item.kind === kind && !before.has(next!.item.key);
      return sameKind ? next!.block.key : order[at]!;
    }
    return parts[0]?.block.key ?? null;
  };

  const settle = (next: ReadonlyArray<ItemPart>) => {
    const before = new Map(parts.map((part) => [part.block.key, part.item]));
    parts = next;
    const { anchor, mark } = state;
    if (anchor !== null && partAt(anchor.key) < 0) {
      const key = heir(anchor.key, before);
      state = { ...state, anchor: key === null ? null : { key, offset: 0 } };
    }
    if (mark !== null && partAt(mark) < 0) state = { ...state, mark: heir(mark, before) };
    order = parts.map((part) => part.block.key);
  };

  /** What was open and is one block with its header has the bar over its whole height. */
  const drawBars = (surface: Surface, key: string) => {
    const top = topOf(state, all);
    const shift = Math.max(0, surface.height - all.total);
    parts.forEach((part, index) => {
      if (part.item.parent !== key) return;
      const start = all.starts[index]! - top + shift;
      for (let y = Math.max(0, start); y < start + all.heights[index]!; y += 1) {
        if (y >= surface.height) return;
        surface.text(0, y, [icon("bar")]);
      }
    });
  };

  const drawFound = (surface: Surface, find: string) => {
    const query = find.toLowerCase();
    const top = topOf(state, all);
    const shift = Math.max(0, surface.height - all.total);
    parts.forEach((part, index) => {
      const start = all.starts[index]! - top + shift;
      if (start >= surface.height || start + all.heights[index]! <= 0) return;
      part.block.lines(all.width).forEach((line, at) => {
        const y = start + at;
        if (y < 0 || y >= surface.height) return;
        const text = line.spans.map((span) => span.text).join("");
        const lower = text.toLowerCase();
        // Letters that change their length would move the marks.
        if (lower.length !== text.length) return;
        for (let from = lower.indexOf(query); from >= 0; from = lower.indexOf(query, from + 1))
          surface.text(measure(text.slice(0, from)), y, text.slice(from, from + query.length), {
            paper: "selected",
          });
      });
    });
  };

  return {
    marked: () => parts[markedIndex(state, all)]?.item ?? null,
    step: (by) => set(step(state, all, by)),
    turn: (by) => set(turnPage(state, all, by)),
    edge: (to) => set(to === "start" ? toStart(state, all) : toEnd(state, all)),
    jump: (by) => {
      const next = jump(state, all, by);
      // Below your last message there is only what came of it.
      set(next === state && by > 0 ? toEnd(state, all) : next);
    },
    toEnd: () => set(AT_END),
    show: (key, mark = key) => {
      wanted = { key, mark };
      changed();
    },
    mark: (key) => set({ ...state, mark: key, follow: state.follow }),
    follows: () => state.follow,
    nearStart: () => topOf(state, all) < all.height,
    draw: (surface, next, { focused, find, onMark }) => {
      const { width, height } = surface;
      if (next !== parts) settle(next);
      if (all.parts !== next || all.width !== width || all.height !== height)
        all = measureParts(next, width, height);
      if (wanted !== null) {
        const index = partAt(wanted.key);
        if (index >= 0) {
          const start = all.starts[index]!;
          const above = wanted.key === wanted.mark && wanted.key !== "new" ? KEEPS_ABOVE : 0;
          state = scrollTo({ ...state, mark: wanted.mark }, all, start - above);
          wanted = null;
        }
      }
      const seen = drawReading(surface, state, all, {
        focused,
        align: "bottom",
        onWheel: (rows) => set(scrollBy(state, all, rows)),
        onMark,
      });
      const marked = parts[markedIndex(state, all)];
      if (focused && marked) {
        if (marked.item.kind === "group" || marked.item.kind === "agents")
          drawBars(surface, marked.item.key);
      }
      if (find !== "") drawFound(surface, find);
      return seen;
    },
  };
}
