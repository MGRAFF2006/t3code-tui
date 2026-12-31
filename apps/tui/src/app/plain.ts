/**
 * Plain mode, for screen readers (docs/design-areas.md). Pages draw as ever, and this turns the finished frame into
 * text with the cursor on the marked row. A screen reader speaks every row that changes, so a row stays where it is as
 * long as it can: what is new comes below, and only when the screen is full does it begin at the top again.
 */
import type { Plain } from "../ui/screen/plain.ts";
import { measure } from "../ui/text/cells.ts";
import { LINES, type Said, sayRow } from "./plain-row.ts";

/** Pages are drawn this much narrower than the window, because words are longer than symbols. */
export const PLAIN_ROOM = 16;
/** One column, whatever the window has: nothing stands beside anything. */
export const PLAIN_WIDEST = 100;

/** Times that count on: `2m 05s`, `11m`, `now`. */
const COUNTS = /\b\d+(?:\.\d+)?[smhdw](?: \d\d[sm])?\b|\bnow\b/gu;

/** How many threads there are and work: `, 1 working`. With many agents that changes all the time. */
const NUMBERS = /(?:, )?\b\d+ (?:threads?|working)\b/gu;
/** What else stands behind a closed part. */
const NEWS = /, \d+ (?:failed|done|woke|limited|interrupted|not sent)\b/gu;

export interface PlainPage {
  /** Another one with each page. */
  readonly key: string;
  /** What is new comes at its end, as in a conversation. */
  readonly grows: boolean;
  /** The first row below the title. */
  readonly top: number;
  /** The rows of a request or a sheet over the page. */
  readonly raised: {
    readonly from: number;
    readonly to: number;
    readonly isSheet: boolean;
  } | null;
  /** The first row of the line somebody writes in. The row above says how things stand. */
  readonly box: number;
  readonly isTyping: boolean;
  /** A letter was typed a moment ago. What it finds can wait until the word is there. */
  readonly isInWord: boolean;
  /** The last key moved the mark, also from a line somebody writes in. */
  readonly isChoosing: boolean;
  /** The last rows say something, in place of the keys. */
  readonly isNotice: boolean;
  /** A program has the page. Its rows are its own. */
  readonly isShell: boolean;
}

export type PlainParts = Pick<PlainPage, "top" | "raised" | "box">;

/** Whole keys only: half a word would be spoken as one. */
const fitting = (text: string, width: number) => {
  if (measure(text) <= width) return text;
  const cut = text.lastIndexOf(", ", width);
  return cut < 0 ? text : text.slice(0, cut);
};
/** A time or a number that only counted on is not news. */
const same = (one: string | undefined, other: string | undefined) => {
  const [was, is] = [one, other].map((text) => {
    const still = text?.replace(COUNTS, "").replace(NUMBERS, "");
    return /, (?:open|closed)$/u.test(still ?? "") ? still!.replace(NEWS, "") : still;
  });
  return was === is;
};

/** Where the new rows begin among the old ones, below 0 when they begin before. null: they are other rows. */
export function shiftOf(old: ReadonlyArray<string>, next: ReadonlyArray<string>): number | null {
  let best = 0;
  let found: number | null = null;
  for (let shift = 0; shift < old.length + next.length; shift += 1) {
    const at = shift < old.length ? shift : old.length - 1 - shift;
    let equal = 0;
    let both = 0;
    next.forEach((text, index) => {
      const before = old[index + at];
      if (before === undefined || (text === "" && before === "")) return;
      both += 1;
      if (same(before, text)) equal += 1;
    });
    if (equal > best && equal * 2 >= both) [best, found] = [equal, at];
  }
  return found;
}

interface Laid {
  readonly key: string;
  /** The screen row of the first of `rows`. */
  readonly at: number;
  readonly rows: ReadonlyArray<string>;
  /** Where a request or a sheet stands: above when it was there first. */
  readonly raised: "above" | "below" | null;
  readonly isSheet: boolean;
}

export function createPlain(pageOf: () => PlainPage): Plain {
  let laid: Laid = { key: "", at: 1, rows: [], raised: null, isSheet: false };
  let before: ReadonlyArray<string> = [];
  return ({ rows, cursor }) => {
    const page = pageOf();
    const { raised, isShell } = page;
    // A page or a sheet that has just come is said at once.
    const known = laid.key === page.key && (laid.raised !== null) === (raised !== null);
    const width = rows[0]?.length ?? 0;
    const last = rows.length - 1;
    const foot = Math.min(page.box - 1, last);
    const said = rows.map((cells, y): Said => {
      if (isShell && y > 0 && y < last)
        return {
          text: LINES.has(cells[0]!) ? "" : cells.join("").trimEnd(),
          at: (x) => x,
          isMarked: false,
        };
      return sayRow(cells, y >= page.box);
    });
    const now = rows.map((_, y) => (y === 0 || y >= foot || isShell ? said[y]!.text : ""));
    /** Where each drawn row went. */
    const placeOf = rows.map((_, y) => (y === 0 || y >= foot || isShell ? y : -1));
    const put = (from: number, to: number) => {
      now[to] = said[from]!.text;
      placeOf[from] = to;
    };
    // A sheet stands below the row it is about, which has a bar too. The keys are in the lower one.
    const marked = said.findLastIndex(({ isMarked }) => isMarked);

    if (!isShell) {
      const end = raised?.from ?? foot;
      const drawn = rows.map((_, y) => y).slice(page.top, end);
      while (drawn.length > 0 && said[drawn[0]!]!.text === "") drawn.shift();
      while (drawn.length > 0 && said[drawn.at(-1)!]!.text === "") drawn.pop();
      const texts = drawn.map((y) => said[y]!.text);
      const asks = raised ? rows.map((_, y) => y).slice(raised.from, raised.to) : [];
      while (asks.length > 0 && said[asks.at(-1)!]!.text === "") asks.pop();

      const isKnown = laid.key === page.key;
      const isSame = isKnown && laid.raised !== null && laid.isSheet === raised?.isSheet;
      const where =
        asks.length === 0
          ? null
          : isSame
            ? laid.raised
            : isKnown && laid.rows.length > 0
              ? "below"
              : "above";
      const needed = where === "below" ? asks.length + 1 : 0;
      let at = where === "above" ? asks.length + 2 : 1;
      if (isKnown && laid.at >= at) ({ at } = laid);
      const fits = (first: number, count: number) => first + count + needed <= foot;
      const shift = isKnown ? shiftOf(laid.rows, texts) : null;
      let kept: ReadonlyArray<string> = [];
      let skipped = 0;
      if (shift !== null && shift >= 0 && page.grows && fits(at, shift + texts.length))
        kept = laid.rows.slice(0, shift);
      else if (shift !== null && shift !== 0 && !fits(at, Math.max(0, shift) + texts.length)) {
        // The screen is full: only what is new, from the top.
        const news = shift > 0 ? laid.rows.length - shift : 0;
        const count = shift > 0 ? texts.length - news : -shift;
        const isSeen =
          marked < 0 || (drawn.indexOf(marked) >= news && drawn.indexOf(marked) < news + count);
        if (count > 0 && isSeen) [skipped, drawn.length] = [news, news + count];
      }
      if (!fits(at, kept.length + drawn.length - skipped))
        at = where === "above" ? asks.length + 2 : 1;
      kept.forEach((text, index) => {
        now[at + index] = text;
      });
      drawn.slice(skipped).forEach((y, index) => {
        put(y, at + kept.length + index);
      });
      const shown = [...kept, ...texts.slice(skipped, drawn.length)];
      const asksAt = where === "above" ? 1 : at + shown.length + (shown.length > 0 ? 1 : 0);
      asks.forEach((y, index) => {
        put(y, asksAt + index);
      });
      laid = { key: page.key, at, rows: shown, raised: where, isSheet: raised?.isSheet === true };
    }

    if (!page.isNotice && !isShell)
      now[last] = fitting(`${page.isTyping ? "Writing. " : "Commands. "}${now[last]}`, width);
    const isOnMark = cursor === null || (page.isChoosing && marked >= 0);
    const target = !isOnMark
      ? { x: said[cursor.y]?.at(cursor.x) ?? 0, y: placeOf[cursor.y] ?? -1 }
      : { x: 0, y: marked < 0 ? -1 : placeOf[marked]! };
    const waits = page.isInWord && known && before.length === now.length;
    const written = now.map((text, y) => {
      const isLater = waits && y > 0 && (y <= foot || (y === last && !page.isNotice));
      return y !== target.y && (isLater || same(before[y], text)) ? before[y]! : text;
    });
    before = written;
    return { rows: written, cursor: target.y < 0 ? null : target };
  };
}
