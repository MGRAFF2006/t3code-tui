/** Where somebody reads: the bar, the scroll and what keeps both still while the thread changes. */
import {
  AT_END,
  drawReading,
  inSight,
  jump,
  markedIndex,
  markPart,
  type Measured,
  measureParts,
  type ReadingState,
  scrollBy,
  scrollTo,
  type Seen,
  step,
  topOf,
  toStart,
  turnPage,
} from "../../ui/blocks/reading.ts";
import { icon } from "../../ui/icons.ts";
import { measure } from "../../ui/text/cells.ts";
import type { Surface } from "../../ui/types.ts";
import type { Item } from "./arrange.ts";
import { type Place, placesIn, stretchesIn } from "./found.ts";
import type { ItemPart } from "./parts.ts";

export interface PlacedPicture {
  readonly id: string;
  readonly png: Uint8Array;
  readonly width: number;
  readonly height: number;
}

export interface Reader {
  readonly marked: () => Item | null;
  /** The message that was marked has just left the queue by itself, so a key that is pressed now was meant for it. */
  readonly slipped: () => boolean;
  /** Somebody has seen it, or takes this one out of the queue here and knows where the bar goes. */
  readonly expects: (key: string | null) => void;
  readonly step: (by: 1 | -1) => void;
  readonly turn: (by: 1 | -1) => void;
  readonly edge: (to: "start" | "end") => void;
  readonly jump: (by: 1 | -1) => void;
  readonly toEnd: () => void;
  /** Shows this item near the top and puts the bar on it. */
  readonly show: (key: string, mark?: string) => void;
  /** The end, or the line above what is new when that is more than a screen. `rows` of it were already read. */
  readonly showNew: (mark: string, rows: number) => void;
  /** Rows an item had in the last frame. */
  readonly rowsOf: (key: string) => number;
  /** Scrolls no more than needed to have this row of a block in sight. */
  readonly showRow: (key: string, line: number) => void;
  readonly search: (query: string) => ReadonlyArray<Place>;
  readonly isAbove: (key: string, other: string) => boolean;
  /** Scrolls until all of an item is in sight. */
  readonly showWhole: (key: string) => void;
  readonly mark: (key: string) => void;
  /** To come back to this place later. */
  readonly keep: () => () => void;
  readonly follows: () => boolean;
  /** Less than a screen is left above. */
  readonly nearStart: () => boolean;
  /** Takes newer parts before they are drawn, to search in them. */
  readonly take: (parts: ReadonlyArray<ItemPart>) => void;
  readonly draw: (
    surface: Surface,
    parts: ReadonlyArray<ItemPart>,
    options: {
      readonly focused: boolean;
      readonly find: { readonly query: string; readonly at: Place | null } | null;
      readonly onMark: (key: string) => void;
      /** The picture an open file shows below its name. */
      readonly pictureOf: (item: Item) => PlacedPicture | null;
    },
  ) => Seen;
}

const KEEPS_ABOVE = 2;
/** As long as Enter still belongs to what was there before a request. */
const SLIPPED_MS = 1_000;

/** The bar is on it to send, change or remove it, so the view goes along with it. */
const canGo = (kind: string) => kind === "queued" || kind === "unconfirmed";

const isAfterword = (item: Item) =>
  item.kind === "changes" ||
  item.kind === "stopped" ||
  item.kind === "failed" ||
  item.kind === "new" ||
  (item.kind === "entry" && (item.entry.kind === "tasks" || item.entry.kind === "notice"));

export function createReader(changed: () => void, now: () => number): Reader {
  let expected: string | null = null;
  let slippedAt = -Infinity;
  let state: ReadingState = AT_END;
  let all: Measured = measureParts([], 80, 1);
  let parts: ReadonlyArray<ItemPart> = [];
  /** Keys in the order of the last frame, to find a place again when an item is gone. */
  let order: ReadonlyArray<string> = [];
  let wanted: { readonly key: string; readonly mark: string; readonly rows?: number } | null = null;

  let whole: string | null = null;

  const set = (next: ReadingState) => {
    if (next.mark !== state.mark) slippedAt = -Infinity;
    state = next;
    changed();
  };
  /** With the bar above the last item somebody reads there, and what comes below must not move it. */
  const read = (next: ReadingState) => {
    const last = parts.findLast((part) => part.markable !== false)?.block.key;
    if (!next.follow || next.mark === null || next.mark === last) return set(next);
    set({ ...scrollTo(next, all, topOf(next, all)), follow: false });
  };
  const partAt = (key: string | null | undefined) =>
    key == null ? -1 : parts.findIndex((part) => part.block.key === key);

  /**
   * An item that was folded away or changed its key leaves its place to the one that now follows the same neighbour,
   * if that is of its kind, else to the neighbour itself.
   */
  const heir = (key: string, before: ReadonlyMap<string, Item>): string | null => {
    const gone = before.get(key);
    const { kind } = gone ?? {};
    // After a queued message was removed or sent, the bar goes to the next one.
    if (gone?.kind === "entry" && gone.entry.kind === "queued") {
      const waiting = order.slice(order.indexOf(key) + 1).find((each) => {
        const item = parts[partAt(each)]?.item;
        return item?.kind === "entry" && item.entry.kind === "queued";
      });
      if (waiting !== undefined) return waiting;
    }
    for (let at = order.indexOf(key) - 1; at >= 0; at -= 1) {
      const index = partAt(order[at]);
      if (index < 0) continue;
      const next = parts[index + 1];
      const sameKind = next?.item.kind === kind && !before.has(next!.item.key);
      return sameKind ? next!.block.key : order[at]!;
    }
    return parts[0]?.block.key ?? null;
  };

  /** Below the last answer there is often only what it changed or planned. The bar starts on the answer. */
  const onAnswer = (from: ReadingState): ReadingState => {
    if (from.mark !== null) return from;
    let index = markedIndex(from, all);
    while (index > 0 && isAfterword(parts[index]!.item)) index -= 1;
    const item = parts[index]?.item;
    const isAnswer = item?.kind === "entry" && item.entry.kind === "message";
    return isAnswer ? { ...from, mark: item.key } : from;
  };

  const settle = (next: ReadonlyArray<ItemPart>) => {
    const before = new Map(parts.map((part) => [part.block.key, part.item]));
    parts = next;
    const { anchor, mark } = state;
    if (anchor !== null && partAt(anchor.key) < 0) {
      const key = heir(anchor.key, before);
      state = { ...state, anchor: key === null ? null : { key, offset: 0 } };
    }
    if (mark !== null && partAt(mark) < 0) {
      const gone = before.get(mark);
      const isQueued = gone?.kind === "entry" && gone.entry.kind === "queued";
      if (isQueued && mark !== expected) slippedAt = now();
      state = { ...state, mark: heir(mark, before) };
    }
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

  const drawRow = (surface: Surface, part: ItemPart) => {
    const top = topOf(state, all);
    const start = all.starts[parts.indexOf(part)]! - top + Math.max(0, surface.height - all.total);
    part.block.lines(all.width).forEach((line, at) => {
      if (start + at < 0 || start + at >= surface.height) return;
      surface.line(start + at, { ...line, paper: "marked" });
      surface.text(0, start + at, [icon("bar")]);
    });
  };

  const drawPictures = (surface: Surface, pictureOf: (item: Item) => PlacedPicture | null) => {
    const top = topOf(state, all);
    const shift = Math.max(0, surface.height - all.total);
    parts.forEach((part, index) => {
      if (part.item.kind !== "attachment") return;
      const y = all.starts[index]! - top + shift + 1;
      const picture = pictureOf(part.item);
      if (picture === null || y >= surface.height || y + picture.height <= 0) return;
      const { width, height, id, png } = picture;
      if (surface.image({ x: 3, y, width, height }, { id, png })) return;
      surface.text(3, Math.max(0, y), "Scroll until all of it is in sight", { ink: "quiet" });
    });
  };

  const drawFound = (surface: Surface, find: string, at: Place | null) => {
    const top = topOf(state, all);
    const shift = Math.max(0, surface.height - all.total);
    parts.forEach((part, index) => {
      const start = all.starts[index]! - top + shift;
      if (start >= surface.height || start + all.heights[index]! <= 0) return;
      const lines = part.block.lines(all.width);
      stretchesIn(lines, find).forEach((stretches, nth) => {
        const current = at?.key === part.block.key && at.nth === nth;
        for (const { line, from, to } of stretches) {
          const y = start + line;
          if (y < 0 || y >= surface.height) continue;
          const text = lines[line]!.spans.map((span) => span.text).join("");
          surface.text(
            measure(text.slice(0, from)),
            y,
            text.slice(from, to),
            current ? { paper: "selected", bold: true } : { underline: true },
          );
        }
      });
    });
  };

  const take = (next: ReadonlyArray<ItemPart>, width = all.width, height = all.height) => {
    if (next !== parts) settle(next);
    if (all.parts !== next || all.width !== width || all.height !== height)
      all = measureParts(next, width, height);
  };

  return {
    take: (next) => take(next),
    marked: () => parts[markedIndex(onAnswer(state), all)]?.item ?? null,
    slipped: () => now() - slippedAt < SLIPPED_MS,
    expects: (key) => {
      expected = key;
      slippedAt = -Infinity;
    },
    step: (by) => read(step(onAnswer(state), all, by)),
    turn: (by) => set(turnPage(state, all, by)),
    edge: (to) => set(to === "start" ? toStart(state, all) : AT_END),
    jump: (by) => {
      const next = jump(onAnswer(state), all, by);
      // Below your last message there is only what came of it.
      if (next.mark === onAnswer(state).mark && by > 0) set(AT_END);
      else read(next);
    },
    toEnd: () => set(AT_END),
    show: (key, mark = key) => {
      wanted = { key, mark };
      changed();
    },
    showNew: (mark, rows) => {
      wanted = { key: "new", mark, rows };
      changed();
    },
    rowsOf: (key) => all.heights[partAt(key)] ?? 0,
    showRow: (key, line) => {
      const index = partAt(key);
      if (index < 0) return;
      const wantedRow = all.starts[index]! + line;
      const top = topOf(state, all);
      const marked = { ...state, mark: key };
      const isSeen = wantedRow >= top && wantedRow < top + all.height;
      // In the middle, so that what stands around it can be read too.
      set(isSeen ? marked : scrollTo(marked, all, wantedRow - Math.floor(all.height / 2)));
    },
    showWhole: (key) => {
      whole = key;
      changed();
    },
    search: (query) => placesIn(parts, all.width, query),
    isAbove: (key, other) => partAt(key) <= partAt(other),
    keep: () => {
      const before = state;
      return () => set(before);
    },
    mark: (key) => read({ ...state, mark: key }),
    follows: () => state.follow,
    nearStart: () => topOf(state, all) < all.height,
    draw: (surface, next, { focused, find, onMark, pictureOf }) => {
      const { width, height } = surface;
      take(next, width, height);
      if (wanted !== null) {
        const index = partAt(wanted.key);
        if (index >= 0) {
          const start = all.starts[index]! + (wanted.rows ?? 0);
          const above = wanted.key === wanted.mark && wanted.key !== "new" ? KEEPS_ABOVE : 0;
          state =
            wanted.rows !== undefined && all.total - start <= all.height
              ? AT_END
              : scrollTo({ ...state, mark: wanted.mark, follow: false }, all, start - above);
          wanted = null;
        }
      }
      if (whole !== null && partAt(whole) >= 0) state = markPart(state, all, partAt(whole));
      whole = null;
      if (focused) {
        const shown = onAnswer(state);
        const item = parts[markedIndex(shown, all)]?.item;
        const next = inSight(shown, all, !(item?.kind === "entry" && canGo(item.entry.kind)));
        if (next !== shown) state = next;
      }
      const seen = drawReading(surface, onAnswer(state), all, {
        focused,
        align: "bottom",
        onWheel: (rows) => set(scrollBy(state, all, rows)),
        onMark,
      });
      const marked = parts[markedIndex(onAnswer(state), all)];
      if (focused && marked) {
        if (marked.item.kind === "group" || marked.item.kind === "agents")
          drawBars(surface, marked.item.key);
        // A message that waits is a row to act on, like one in a list.
        if (marked.item.kind === "entry" && marked.item.entry.kind === "queued")
          drawRow(surface, marked);
      }
      drawPictures(surface, pictureOf);
      if (find !== null) drawFound(surface, find.query, find.at);
      return seen;
    },
  };
}
