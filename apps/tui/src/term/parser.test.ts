// oxlint-disable effecttsgo/node-builtin-import -- recordings from real terminals are files
import * as NodeFS from "node:fs";
import { expect, it } from "@effect/vitest";
import { InputParser, type InputToken } from "./parser.ts";

interface Recording {
  /** Everything the terminal answered at the start. */
  readonly answers: string;
  /** What was pressed, and the bytes that came, one character per byte. */
  readonly pressed: ReadonlyArray<readonly [action: string, bytes: string]>;
}

const folder = new URL("fixtures/", import.meta.url);
const recordings = NodeFS.readdirSync(folder).map((file): [string, Recording] => [
  file.replace(".json", ""),
  JSON.parse(NodeFS.readFileSync(new URL(file, folder), "utf8")),
]);

const describe = (token: InputToken): string => {
  if (token.type === "reply") return `reply ${token.reply.kind}`;
  if (token.type === "paste") return `paste ${JSON.stringify(token.text)}`;
  if (token.type === "focus") return `focus ${token.focused}`;
  if (token.type === "mouse-report")
    return `mouse ${token.code} ${token.released ? "up" : "down"} ${token.x},${token.y}`;
  const held = (["ctrl", "alt", "shift"] as const).filter((name) => token[name]);
  const key = [...held, token.key].join("+");
  return token.text === null ? key : `${key} "${token.text}"`;
};

/** Feeds the pieces as separate reads. `null` is a pause, after which an unfinished piece is given up. */
const read = (pieces: ReadonlyArray<string | null>, console = false): string => {
  const seen: Array<string> = [];
  const parser = new InputParser((token) => seen.push(describe(token)), console);
  for (const piece of pieces) {
    if (piece !== null) parser.feed(Buffer.from(piece, "latin1"));
    else if (parser.unfinished !== null) parser.giveUp();
  }
  return seen.join(", ");
};

/** What a press must become, and where a terminal or tmux keeps the difference from us, what comes instead. */
const LEGACY = /tmux|xterm|wezterm|linux/;
const PRESSED: Readonly<Record<string, readonly [string, ...Array<readonly [RegExp, string]>]>> = {
  Up: ["up"],
  "shift+Up": ["shift+up", [/linux/, "up"]],
  "ctrl+Left": ["ctrl+left", [/linux/, "left"]],
  "alt+Right": ["alt+right"],
  Home: ["home"],
  "shift+End": ["shift+end", [/linux/, "end"]],
  Delete: ["delete"],
  Insert: ["insert"],
  Prior: ["pageup"],
  Next: ["pagedown"],
  Escape: ["escape"],
  Tab: ["tab"],
  "shift+Tab": ["shift+tab"],
  "ctrl+Tab": ["ctrl+tab", [/(?:alacritty|kitty).*tmux/, "tab"]],
  Return: ["enter"],
  "shift+Return": ["shift+enter", [/(?:alacritty|kitty).*tmux|alacritty-0.13|linux/, "enter"]],
  "ctrl+Return": ["ctrl+enter", [/(?:alacritty|kitty).*tmux|linux/, "enter"]],
  "alt+Return": ["alt+enter", [LEGACY, "escape, enter"]],
  KP_Enter: ["enter", [/(?:alacritty|xterm).*tmux/, "ctrl+j"]],
  KP_5: ['5 "5"'],
  BackSpace: ["backspace"],
  "ctrl+BackSpace": ["ctrl+backspace", [/wezterm.*tmux/, "ctrl+backspace"], [LEGACY, "backspace"]],
  "alt+BackSpace": [
    "alt+backspace",
    [/tmux|xterm|wezterm|linux|alacritty-0.13/, "escape, backspace"],
  ],
  space: ['space " "'],
  "shift+space": ['space " "'],
  "ctrl+space": ["ctrl+space"],
  a: ['a "a"'],
  A: ['shift+a "A"'],
  "alt+a": ["alt+a", [LEGACY, 'escape, a "a"']],
  "ctrl+a": ["ctrl+a"],
  "ctrl+c": ["ctrl+c"],
  "ctrl+shift+c": ["ctrl+shift+c", [LEGACY, "ctrl+c"]],
  "ctrl+i": ["ctrl+i", [LEGACY, "tab"]],
  "ctrl+j": ["ctrl+j"],
  "ctrl+s": ["ctrl+s"],
  "ctrl+z": ["ctrl+z"],
  slash: ['/ "/"'],
  "ctrl+slash": ["ctrl+/", [/linux/, "backspace"], [LEGACY, "ctrl+_"]],
  at: ['@ "@"'],
  udiaeresis: ['ü "ü"'],
  EuroSign: ['€ "€"'],
  F1: ["f1"],
  F3: ["f3"],
  F5: ["f5"],
  F12: ["f12"],
  "shift+F5": ["shift+f5", [/linux/, "f17"]],
  "Escape+x": ['escape, x "x"'],
};

it.each(recordings)("%s: every key arrives right", (name, { pressed, answers }) => {
  const console = name.startsWith("linux");
  const wrong: Array<string> = [];
  for (const [action, bytes] of pressed) {
    const expected = PRESSED[action];
    if (expected === undefined) continue;
    const [usual, ...others] = expected;
    const wanted = others.find(([where]) => where.test(name))?.[1] ?? usual;
    // Whole, and split after every single byte.
    for (const got of [read([bytes, null], console), read([...bytes, null], console)])
      if (got !== wanted) wrong.push(`${action}: ${JSON.stringify(bytes)} became ${got}`);
  }
  expect(wrong).toEqual([]);
  expect(pressed.length).toBeGreaterThan(30);
  // Answers are answers wherever they are split, and typing between two of them is kept.
  for (const got of [read([answers]), read([...answers])])
    expect(got.replace(/(?:reply [a-z-]+|focus \w+)(?:, )?/g, "")).toBe("");
  const typedBetween = answers.replaceAll("\x1b]4;", "j\x1b]4;");
  expect(read([typedBetween]).replaceAll(/(?:reply [a-z-]+|focus \w+)(?:, )?/g, "")).toMatch(
    /^(?:j "j"(?:, )?)*$/,
  );
});

const utf8 = (text: string) => Buffer.from(text, "utf8").toString("latin1");

it.each<[name: string, pieces: ReadonlyArray<string | null>, wanted: string]>([
  ["Esc alone", ["\x1b", null], "escape"],
  ["Esc twice", ["\x1b\x1b", null], "escape, escape"],
  ["Esc and an arrow in one read", ["\x1b\x1b[A"], "escape, up"],
  ["Esc and [ as two keys", ["\x1b[", null], 'escape, [ "["'],
  ["Esc and ] and a word", ["\x1b]", "ok"], 'escape, ] "]", o "o", k "k"'],
  ["an arrow whose Esc came long before", ["\x1b", null, "[A"], "escape, up"],
  ["an answer whose Esc came long before", ["\x1b", null, "[?62;22c"], "escape, reply attributes"],
  ["[ typed after Esc", ["\x1b", null, "[", "A"], 'escape, [ "[", shift+a "A"'],
  ["half an answer, then silence", ["\x1b]11;rgb:00", null, "a"], 'a "a"'],
  ["half a key, then silence", ["\x1b[1;", null, "a"], 'a "a"'],
  ["a sequence broken off by a key", ["\x1b[1;2\r"], "enter"],
  ["an answer broken off by a key", ["\x1b]11;rgb:\x1b[A"], "up"],
  ["an answer that ends with a bell", ["\x1b]11;rgb:00/00/00\x07a"], 'reply color, a "a"'],
  ["an unknown answer", ["\x1b[?9999;1z\x1bP9+zz\x1b\\"], "reply unknown, reply unknown"],
  ["two commands in one read", ["jj"], 'j "j", j "j"'],
  ["input method", [utf8("日本語")], '日本語 "日本語"'],
  ["input method with ASCII", [utf8("今日ok")], '今日 "今日", o "o", k "k"'],
  ["a character split over reads", ["\xe6\x97", "\xa5"], '日 "日"'],
  ["broken UTF-8", ["\xffa\xc3", null, "b"], 'a "a", b "b"'],
  ["paste", ["\x1b[200~a\r\nb\x1b[201~"], 'paste "a\\nb"'],
  ["paste in pieces", ["\x1b[20", "0~a", "\x1b[2", "01", "~x"], 'paste "a", x "x"'],
  ["an empty paste, as for an image", ["\x1b[200~\x1b[201~"], 'paste ""'],
  [
    "a paste that contains the end mark",
    ["\x1b[200~a\x1b[201~\rrm\x1b[201~"],
    'paste "a[201~\\nrm"',
  ],
  ["two pastes", ["\x1b[200~a\x1b[201~\x1b[200~b\x1b[201~"], 'paste "a", paste "b"'],
  ["a paste with codes and tabs", ["\x1b[200~\x1b[31m\ta\x07\x1b[201~"], 'paste "[31m\\ta"'],
  ["a paste that never ends", ["\x1b[200~abc", null, "x"], 'paste "abc", x "x"'],
  [
    "rxvt",
    ["\x1b[7~\x1b[8^\x1b[a\x1bOa\x1b[3$"],
    "home, ctrl+end, shift+up, ctrl+up, shift+delete",
  ],
  ["keypad mode left on", ["\x1bOM\x1bOu\x1bOk"], 'enter, 5 "5", + "+"'],
  ["xterm, all keys", ["\x1b[27;5;99~\x1b[27;6;67~\x1b[27;2;47~"], 'ctrl+c, ctrl+shift+c, / "/"'],
  ["Kitty, Russian Ctrl+C", ["\x1b[1089::99;5u"], "ctrl+c"],
  ["Kitty, German Ctrl+ö", ["\x1b[246::59;5u"], "ctrl+ö"],
  ["Kitty, Ctrl+Shift+ß is Ctrl+?", ["\x1b[223:63:45;6u"], "ctrl+?"],
  ["Kitty, text of its own", ["\x1b[97;;228u"], 'ä "ä"'],
  ["Kitty, letting go", ["\x1b[97;1:3u\x1b[1;1:3A"], ""],
  ["Kitty, Super and Caps Lock", ["\x1b[97;9u\x1b[57358u"], ""],
  ["mouse", ["\x1b[<0;3;4M\x1b[<0;3;4m"], "mouse 0 down 2,3, mouse 0 up 2,3"],
  ["mouse of an old terminal", ["\x1b[M #$"], "mouse 0 down 2,3"],
  ["focus and typing", ["a\x1b[I\x1b[Ob"], 'a "a", focus true, focus false, b "b"'],
])("%s", (_name, pieces, wanted) => {
  expect(read(pieces)).toBe(wanted);
});
