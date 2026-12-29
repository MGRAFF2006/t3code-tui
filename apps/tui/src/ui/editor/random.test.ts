/** Many random hands on the keyboard. Finds what no table thinks of. */
import { expect, it } from "@effect/vitest";
import type { TerminalEvent } from "../../term/types.ts";
import { graphemeSegmenter } from "@t3tools/shared/graphemes";
import { nextStop, PIECE, snap } from "./cells.ts";
import {
  complete,
  createEditor,
  type EditorState,
  fromFile,
  fromText,
  insert,
  ofPiece,
  redo,
  selection,
  sized,
  tokenAt,
  toFile,
  undo,
  update,
  withSent,
} from "./index.ts";
import { columnOf, layoutOf, rowAt, rowOf } from "./layout.ts";
import { key, mouse, paste, show } from "./screen.ts";
import { wrapLine } from "./wrap.ts";

/** A repeatable random number source. */
function dice(seed: number) {
  let value = seed;
  return (sides: number) => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return Math.floor((value / 2 ** 32) * sides);
  };
}

// Halves of sequences are in here on purpose: they join and part when text around them changes.
const TEXTS = [
  ..."ab Z_.-(' ",
  "\t",
  "ü",
  "é",
  "́",
  "‍",
  "️",
  "👩",
  "🏽",
  "👨‍👩‍👧",
  "🇩",
  "🇪",
  "🇩🇪",
  "好",
  "、",
  "が",
  "한",
  "ก็",
  "किं",
  "@src",
  "$rev",
];
const KEYS = ["left", "right", "up", "down", "home", "end"].flatMap((name) => [
  name,
  `shift+${name}`,
  `ctrl+${name}`,
  `ctrl+shift+${name}`,
]);
const EDITS = [
  "backspace",
  "delete",
  "ctrl+backspace",
  "ctrl+delete",
  "ctrl+w",
  "ctrl+u",
  "ctrl+j",
  "ctrl+a",
  "ctrl+x",
  "ctrl+z",
  "ctrl+y",
  "alt+b",
  "alt+f",
  "alt+d",
];

function step(state: EditorState, roll: (sides: number) => number): EditorState {
  const pick = <A>(from: ReadonlyArray<A>) => from[roll(from.length)] as A;
  const send = (event: TerminalEvent) => update(state, event).state;
  switch (roll(12)) {
    case 0:
      return insert(
        state,
        ofPiece({ id: `p${roll(9)}`, kind: "image", label: `[Image ${roll(200)}]`, text: "" }),
      );
    case 1:
      return send(paste(Array.from({ length: roll(30) }, () => pick([...TEXTS, "\n"])).join("")));
    case 2:
      return send(
        mouse(
          pick(["press", "drag", "drag", "release"]),
          roll(30),
          roll(8) - 1,
          1 + roll(3),
          roll(4) === 0,
        ),
      );
    case 3:
      return sized(state, 1 + roll(24), 1 + roll(6));
    case 4: {
      const token = tokenAt(state);
      return token === null
        ? state
        : complete(state, token, { id: "f", kind: "file", label: "@src/a.ts", text: "a" });
    }
    case 5: {
      const file = toFile(state.document);
      const at = snap(file, roll(file.length + 1));
      return roll(4) === 0
        ? fromFile(state, file.slice(0, at) + pick(TEXTS) + file.slice(at + roll(5)))
        : state;
    }
    case 6:
    case 7:
      return send(key(pick(KEYS)));
    case 8:
      return send(key(pick(EDITS)));
    default: {
      const text = pick(TEXTS);
      return send({ type: "key", key: text, ctrl: false, alt: false, shift: false, text });
    }
  }
}

const LETTER = /^[\p{L}\p{Emoji_Presentation}]\u0301?$/u;

/** Boundaries by the segmenter alone, over the whole text, not by our shortcut around one place. */
function boundaries(text: string): ReadonlySet<number> {
  const found = new Set([0, text.length]);
  for (const { index } of graphemeSegmenter().segment(text)) found.add(index);
  for (let at = 0; at < text.length; at += 1) if (text[at] === PIECE) found.add(at).add(at + 1);
  return found;
}

it("never puts the cursor inside a character or a piece, and undoing everything gives the start back", () => {
  for (let seed = 1; seed <= 120; seed += 1) {
    const roll = dice(seed);
    const first = fromText(seed % 3 === 0 ? "start 👩‍🚀\nhere" : "");
    let state = sized(createEditor({}, first), 20, 4);
    if (seed % 5 === 0) state = withSent(state, [fromText("sent\nbefore"), fromText("🇩🇪")]);
    for (let count = 0; count < 120; count += 1) {
      state = step(state, roll);
      const { document, caret } = state;
      const where = `seed ${seed}, step ${count}`;
      const allowed = boundaries(document.text);
      if (!allowed.has(caret.at) || !allowed.has(caret.anchor))
        expect.fail(
          `${where}: cursor ${caret.at}, ${caret.anchor} in ${JSON.stringify(document.text.slice(Math.max(0, caret.at - 12), caret.at))}|${JSON.stringify(document.text.slice(caret.at, caret.at + 8))}`,
        );
      const pieces = document.text.split(PIECE).length - 1;
      if (pieces !== document.pieces.length) expect.fail(`${where}: pieces lost`);
      if (count % 6 === 0) {
        // Throws when the cursor or a row is drawn outside of the box.
        const rows = show(state);
        if (selection(state).start === selection(state).end && !rows.join("").includes("|"))
          expect.fail(`${where}: no cursor`);
        const under = document.text.slice(caret.at, nextStop(document.text, caret.at));
        if (caret.at === caret.anchor && !caret.rowEnd && state.width > 3 && LETTER.test(under)) {
          const seen = rows.join("\n").split("|")[1] ?? "";
          if (!seen.startsWith(under)) expect.fail(`${where}: cursor beside ${under}: ${rows}`);
        }
      }
    }
    while (state.redo !== null) state = redo(state);
    const last = state;
    while (state.undo !== null) state = undo(state);
    const start = state;
    while (state.redo !== null) state = redo(state);
    expect(state.document).toEqual(last.document);
    state = start;
    if (state.browsing === null) expect(state.document).toEqual(first);
  }
});

it("wraps without losing or overfilling, and finds every place again", () => {
  for (let seed = 1; seed <= 1500; seed += 1) {
    const roll = dice(seed);
    const all = roll(2) === 0 ? [..."ab    -"] : [...TEXTS, "word ", PIECE];
    const text = Array.from({ length: roll(60) }, () => all[roll(all.length)]).join("");
    const pieces = text
      .split(PIECE)
      .slice(1)
      .map((_, index) => ({ id: `${index}`, kind: "x", label: `[Image ${index}]`, text: "" }));
    const document = { text, pieces };
    const width = 1 + roll(14);
    const layout = layoutOf(document, width);
    const allowed = boundaries(text);
    for (let row = 0; row < layout.rows; row += 1) {
      const { start, end, soft } = rowAt(layout, row);
      expect(allowed.has(start) && allowed.has(end) && (end > start || layout.rows === 1)).toBe(
        true,
      );
      expect(rowOf(layout, { at: start, rowEnd: false })).toBe(row);
      if (soft) expect(rowOf(layout, { at: end, rowEnd: true })).toBe(row);
      const seen = text.slice(start, end).trimEnd().length + start;
      const column = columnOf(document, layout, { at: seen, rowEnd: seen === end && soft });
      expect(column).toBeLessThanOrEqual(width);
    }
    // The fast way for plain text must agree with the general one, which any other character switches on.
    if (/^[ -~]*$/.test(text)) {
      const general = wrapLine(`${text} \t`, [], width).filter((start) => start < text.length);
      expect(wrapLine(text, [], width)).toEqual(general.length === 0 ? [0] : general);
    }
  }
});
