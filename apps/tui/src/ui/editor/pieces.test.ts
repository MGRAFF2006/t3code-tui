/** Pieces, paste, sent messages, suggestions and $EDITOR, as a person meets them. */
import { describe, expect, it } from "@effect/vitest";
import {
  canUnfold,
  changePiece,
  cleared,
  complete,
  createEditor,
  type Document,
  type EditorState,
  filePiece,
  fromFile,
  fromMessage,
  fromText,
  hidden,
  insert,
  ofPiece,
  plainText,
  sized,
  skillPiece,
  toFile,
  toMessage,
  tokenAt,
  unfold,
  update,
  withSent,
} from "./index.ts";
import { box, key, paste, play, show } from "./screen.ts";

const IMAGE = {
  id: "i1",
  kind: "image",
  label: "[Image 1: foto.png]",
  text: "",
  data: { file: "/tmp/foto.png" },
};
const clock = filePiece("src/clock.ts", "[clock.ts](src/clock.ts)");
const empty = () => box(createEditor(), 40);
const withImage = () => play(insert(play(empty(), "see "), ofPiece(IMAGE)), " here");
const type = (text: string) => play(empty(), text);

describe("a piece", () => {
  it("is one step for the arrows and one Backspace", () => {
    const before = play(withImage(), "<left><left><left><left><left>");
    expect(show(before)).toEqual(["see [Image 1: foto.png]| here"]);
    expect(show(play(before, "<left>"))).toEqual(["see |[Image 1: foto.png] here"]);
    expect(show(play(before, "<backspace>"))).toEqual(["see | here"]);
    expect(show(play(before, "<backspace><ctrl+z>"))).toEqual(show(before));
  });

  it("is sent with its place and data, and copied as its text", () => {
    const state = play(insert(type("read "), ofPiece(clock)), " now");
    const { text, pieces } = toMessage(state.document);
    expect(text).toBe("read [clock.ts](src/clock.ts) now");
    expect(pieces.map(({ piece, start, end }) => [piece.data, text.slice(start, end)])).toEqual([
      [{ path: "src/clock.ts" }, "[clock.ts](src/clock.ts)"],
    ]);
    expect(update(play(state, "<ctrl+a>"), key("ctrl+c")).copy).toBe(text);
  });

  it("comes back when what was cut is pasted", () => {
    const cut = update(play(withImage(), "<ctrl+a>"), key("ctrl+x"));
    const back = play(cut.state, paste(cut.copy ?? ""));
    expect(show(back)).toEqual(["see [Image 1: foto.png] here|"]);
    expect(back.document.pieces).toEqual([IMAGE]);
  });

  it("shows a new label everywhere, also after undo", () => {
    const removed = play(withImage(), "<ctrl+a><backspace>");
    const changed = changePiece(removed, "i1", (piece) => ({ ...piece, label: "[Image 1: 43 %]" }));
    expect(show(play(changed, "<ctrl+z>"))).toEqual(["‹see [Image 1: 43 %] here›|"]);
  });

  it("is cut at the edge of a narrow box and never wraps inside", () => {
    expect(show(box(withImage(), 13))).toEqual(["see", "[Image 1: f…", "here|"]);
  });
});

describe("a paste", () => {
  const long = Array.from({ length: 214 }, (_, line) => `line ${line}`).join("\r\n");

  it("loses line endings, colours and control characters", () => {
    const state = play(empty(), paste("a\r\nb\rc \u001b[31mred\u001b[0m\u0007\u0000 ‮d￼"));
    expect(state.document).toEqual({ text: "a\nb\nc red d", pieces: [] });
  });

  it("folds when long, numbers what is there, and unfolds", () => {
    const folded = play(empty(), "see ", paste(long), paste("x\n".repeat(20)));
    expect(folded.document.pieces.map(({ label }) => label)).toEqual([
      "[Text 1: 214 lines]",
      "[Text 2: 20 lines]",
    ]);
    expect(plainText(folded.document)).toBe(`see ${long.replaceAll("\r", "")}${"x\n".repeat(20)}`);
    const first = play(folded, "<backspace>");
    expect(canUnfold(first)).toBe(true);
    expect(unfold(first).document).toEqual(fromText(`see ${long}`));
  });

  it("is plain after one undo and gone after two", () => {
    const folded = play(empty(), "see ", paste(long));
    expect(play(folded, "<ctrl+z>").document).toEqual(fromText(`see ${long}`));
    expect(play(folded, "<ctrl+z><ctrl+z>").document.text).toBe("see ");
  });

  it("stays one line in a filter", () => {
    const filter = box(createEditor({ multiline: false, label: "Filter" }), 40);
    expect(show(play(filter, paste("  one\n  two\n"), "<ctrl+j>"))).toEqual(["Filter one two|"]);
  });
});

describe("sent messages", () => {
  const sent = [fromText("first"), fromText("second\nmessage")];
  const start = () => play(withSent(empty(), sent), "draft");

  it("come on Up at the very start, and the draft waits", () => {
    const at = (steps: string) => show(play(start(), steps));
    expect(at("<up>")).toEqual(["|draft"]);
    expect(at("<up><up>")).toEqual(["|second", "message"]);
    expect(at("<up><up><up>")).toEqual(["|first"]);
    expect(at("<up><up><up><up>")).toEqual(["|first"]);
    expect(at("<up><up><up><down>")).toEqual(["|second", "message"]);
    expect(at("<up><up><up><down><down>")).toEqual(["|draft"]);
  });

  it("can be moved through and changed, and nothing is lost by turning on", () => {
    const changed = play(start(), "<up><up><right><down><end>!");
    expect(show(changed)).toEqual(["second", "message!|"]);
    const away = play(changed, "<ctrl+home><up>");
    expect(show(away)).toEqual(["|first"]);
    const back = play(away, "<down>");
    expect(back.document.text).toBe("second\nmessage!");
    const draft = play(back, "<down>");
    expect(show(draft)).toEqual(["|draft"]);
    expect(play(draft, "<up>").document.text).toBe("second\nmessage!");
    expect(play(draft, "<up><ctrl+z>").document.text).toBe("second\nmessage");
  });

  it("give the draft back after one was sent again", () => {
    expect(show(cleared(play(start(), "<up><up>")))).toEqual(["|draft"]);
    expect(show(cleared(start()))).toEqual(["|"]);
  });
});

describe("suggestions", () => {
  it.each([
    ["see @src/cl", { kind: "path", query: "src/cl", start: 4, end: 11, atStart: false }],
    ["/pl", { kind: "slash-command", query: "pl", start: 0, end: 3, atStart: true }],
    ["use $rev", { kind: "skill", query: "rev", start: 4, end: 8, atStart: false }],
    ["it costs $5", null],
    ["mail me@home", null],
    ["done ", null],
  ])("for %s", (text, token) => {
    expect(tokenAt(type(text))).toEqual(token);
  });

  it("replace the token by a piece as one undo step", () => {
    const typed = type("see @cl");
    const chosen = complete(typed, tokenAt(typed) ?? { start: 0, end: 0 }, clock);
    expect(show(chosen)).toEqual(["see @src/clock.ts |"]);
    expect(show(play(chosen, "<ctrl+z>"))).toEqual(["see @cl|"]);
    expect(tokenAt(play(chosen, "<backspace>"))).toBeNull();
    expect(tokenAt(play(chosen, "<backspace>@a"))?.start).toBe(5);
  });

  it("use the space that is already there", () => {
    const typed = play(type("see @cl now"), "<ctrl+left><left>");
    const chosen = complete(typed, tokenAt(typed) ?? { start: 0, end: 0 }, clock);
    expect(show(chosen)).toEqual(["see @src/clock.ts |now"]);
  });
});

describe("$EDITOR", () => {
  const state = () => play(insert(play(withImage(), " and "), ofPiece(clock)), " twice");
  const edited = (change: (file: string) => string): EditorState =>
    fromFile(state(), change(toFile(state().document)));
  const seen = (document: Document) => toFile(document);

  it("shows labels and gives the same text back", () => {
    expect(toFile(state().document)).toBe("see [Image 1: foto.png] here and @src/clock.ts twice");
    const same = state();
    expect(fromFile(same, `${toFile(same.document)}\n`)).toBe(same);
  });

  it.each([
    ["words changed around it", (file: string) => file.replace("here", "there"), ["i1", clock.id]],
    ["one deleted", (file: string) => file.replace("[Image 1: foto.png] ", ""), [clock.id]],
    ["a label broken", (file: string) => file.replace("foto", "fotos"), [clock.id]],
    ["both swapped", () => "@src/clock.ts, [Image 1: foto.png]", [clock.id, "i1"]],
    ["everything gone", () => "", []],
    ["a label typed twice", (file: string) => `${file} [Image 1: foto.png]`, ["i1", clock.id]],
  ])("keeps pieces: %s", (_what, change, ids) => {
    const after = edited(change);
    expect(seen(after.document)).toBe(change(toFile(state().document)));
    expect(after.document.pieces.map(({ id }) => id)).toEqual(ids);
    expect(play(after, "<ctrl+z>").document).toEqual(state().document);
  });
});

it("reads links and skills in stored text as pieces", () => {
  const text = "look at [clock.ts](src/clock.ts) with $review, $5 and [x](https://a.b)";
  const document = fromMessage(text);
  expect(toFile(document)).toBe("look at @src/clock.ts with $review, $5 and [x](https://a.b)");
  expect(document.pieces).toEqual([clock, skillPiece("review")]);
  expect(plainText(document)).toBe(text);
  expect(plainText(fromMessage("$review"))).toBe("$review");
});

it("leaves the keys of the owner alone", () => {
  const owners = [
    "enter",
    "escape",
    "tab",
    "ctrl+k",
    "ctrl+s",
    "ctrl+c",
    "ctrl+z",
    "pageup",
    "down",
    "alt+x",
  ];
  for (const name of owners)
    expect([name, update(empty(), key(name)).handled]).toEqual([name, false]);
});

it("says how much is hidden", () => {
  const state = sized(play(empty(), "1<ctrl+j>2<ctrl+j>3<ctrl+j>4<ctrl+j>5<up>"), 40, 2);
  expect(hidden(state)).toEqual({ above: 2, below: 1 });
});
