/** What a person types, and what then stands on the screen: `|` is the cursor, `‹ ›` the selection. */
import { describe, expect, it } from "@effect/vitest";
import type { TerminalEvent } from "../../term/types.ts";
import { createEditor } from "./index.ts";
import { box, mouse, paste, play, show } from "./screen.ts";

type Case = readonly [
  what: string,
  width: number,
  steps: ReadonlyArray<string | TerminalEvent>,
  seen: ReadonlyArray<string>,
];

const click = (x: number, y: number, clicks = 1) => mouse("press", x, y, clicks);

const table = (name: string, cases: ReadonlyArray<Case>) =>
  describe(name, () => {
    it.each(cases)("%s", (_what, width, steps, seen) => {
      expect(show(play(box(createEditor(), width), ...steps))).toEqual(seen);
    });
  });

table("wrapping", [
  ["by words, the space hangs over", 12, ["hello big world"], ["hello big", "world|"]],
  ["a full row keeps the cursor behind it", 6, ["hello"], ["hello|"]],
  ["the space after a full row stays there", 6, ["hello "], ["hello|"]],
  ["and the next letter goes on below", 6, ["hello w"], ["hello", "w|"]],
  ["a word longer than the row is cut", 6, ["abcdefgh"], ["abcde", "fgh|"]],
  ["Chinese breaks between characters", 6, ["你好世界"], ["你好", "世界|"]],
  ["but not before a full stop", 7, ["你好世。"], ["你好", "世。|"]],
  ["one column", 2, ["abc"], ["a", "b", "c|"]],
  ["wide characters in one column", 2, ["你a"], ["你", "a|"]],
  ["tabs", 12, [paste("a\tb")], ["a   b|"]],
]);

table("moving", [
  ["left over an emoji family", 20, ["a👨‍👩‍👧b<left><left>"], ["a|👨‍👩‍👧b"]],
  ["left over a flag", 20, ["🇩🇪🇫🇷<left>"], ["🇩🇪|🇫🇷"]],
  ["left over a combining mark", 20, ["éx<left><left>"], ["|éx"]],
  [
    "up and down keep the column",
    20,
    ["long line<ctrl+j>ab<ctrl+j>long line<up><up>"],
    ["long line|", "ab", "long line"],
  ],
  [
    "also through a wide character",
    20,
    ["abcd<ctrl+j>你好<ctrl+j>abcd<left><up><up>"],
    ["abc|d", "你好", "abcd"],
  ],
  ["up goes by screen row", 7, ["hello world<up>"], ["hello|", "world"]],
  ["up on the first row goes to its start", 20, ["hello<up>"], ["|hello"]],
  ["down on the last row goes to its end", 20, ["hello<home><down>"], ["hello|"]],
  ["Home goes to the start of the row", 7, ["hello world<home>"], ["hello", "|world"]],
  ["Home again to that of the line", 7, ["hello world<home><home>"], ["|hello", "world"]],
  ["End to the end of the row", 7, ["hello world<home><home><end>"], ["hello |", "world"]],
  [
    "End again to that of the line",
    7,
    ["hello world<home><home><end><ctrl+e>"],
    ["hello", "world|"],
  ],
  ["Ctrl+Home", 7, ["a<ctrl+j>b<ctrl+home>"], ["|a", "b"]],
  [
    "word left",
    30,
    ["let größe = b.c<ctrl+left><ctrl+left><ctrl+left><ctrl+left><ctrl+left>"],
    ["let |größe = b.c"],
  ],
  ["word right", 30, ["don't stop<home><ctrl+right>"], ["don't| stop"]],
  ["Alt+B and Alt+F", 30, ["one two<alt+b><alt+b><alt+f>"], ["one| two"]],
  ["Japanese by dictionary", 30, ["東京都に住む<ctrl+left><ctrl+left>"], ["東京都|に住む"]],
]);

table("deleting", [
  ["Backspace takes a whole emoji", 20, ["a👍🏽<backspace>"], ["a|"]],
  ["Delete takes a whole flag", 20, ["🇩🇪x<home><delete>"], ["|x"]],
  ["Ctrl+W", 20, ["one two  <ctrl+w>"], ["one |"]],
  ["Ctrl+Backspace", 20, ["a.b<ctrl+backspace>"], ["a.|"]],
  ["Ctrl+Backspace joins lines alone", 20, ["one<ctrl+j><ctrl+backspace>"], ["one|"]],
  ["Alt+D", 20, ["one two<home><alt+d>"], ["| two"]],
  [
    "Ctrl+U to the start of the line",
    20,
    ["one<ctrl+j>two three<ctrl+left><ctrl+u>"],
    ["one", "|three"],
  ],
  ["Ctrl+U at the start joins", 20, ["one<ctrl+j><ctrl+u>"], ["one|"]],
]);

table("selecting", [
  ["with Shift", 20, ["hello<shift+left><shift+left>"], ["hel‹|lo›"]],
  ["by word", 20, ["one two<ctrl+shift+left>"], ["one ‹|two›"]],
  ["everything", 20, ["one<ctrl+j>two<ctrl+a>"], ["‹one ›", "‹two›|"]],
  ["typing replaces it", 20, ["one two<ctrl+shift+left>x"], ["one x|"]],
  ["left leaves it at its start", 20, ["hello<shift+left><shift+left><left>"], ["hel|lo"]],
  ["right leaves it at its end", 20, ["hello<shift+home><right>"], ["hello|"]],
  ["Ctrl+X takes it out", 20, ["one two<ctrl+shift+left><ctrl+x>"], ["one |"]],
  ["upwards", 20, ["ab<ctrl+j>cd<left><shift+up>"], ["a‹|b ›", "‹c›d"]],
]);

table("the mouse", [
  [
    "a click leaves nothing marked",
    20,
    ["hello", click(2, 0), mouse("drag", 2, 0), mouse("release", 2, 0)],
    ["he|llo"],
  ],
  ["a click behind the text", 20, ["hello", click(15, 0)], ["hello|"]],
  ["a click below the text", 20, ["one<ctrl+j>two<ctrl+home>", click(1, 4)], ["one", "t|wo"]],
  ["on the second half of a wide character", 20, ["你好", click(3, 0)], ["你|好"]],
  ["dragging", 20, ["hello", click(1, 0), mouse("drag", 3, 0)], ["h‹el›|lo"]],
  ["dragging back", 20, ["hello", click(3, 0), mouse("drag", 1, 0)], ["h‹|el›lo"]],
  ["double click", 20, ["one two.three", click(5, 0), click(5, 0, 2)], ["one ‹two›|.three"]],
  [
    "double click and drag goes by words",
    20,
    ["one two three", click(5, 0, 2), mouse("drag", 9, 0)],
    ["one ‹two three›|"],
  ],
  [
    "and backwards",
    20,
    ["one two three", click(5, 0, 2), mouse("drag", 1, 0)],
    ["‹|one two› three"],
  ],
  [
    "triple click takes the line, wrapped or not",
    7,
    ["a<ctrl+j>hello world<ctrl+j>b", click(1, 2, 3)],
    ["a", "‹hello ›", "‹world›|", "b"],
  ],
  ["Shift and click", 20, ["hello<home>", mouse("press", 3, 0, 1, true)], ["‹hel›|lo"]],
]);

table("undo", [
  ["takes back a word", 20, ["one two<ctrl+z>"], ["one |"]],
  ["then the one before", 20, ["one two<ctrl+z><ctrl+z>"], ["|"]],
  ["redo brings it back", 20, ["one two<ctrl+z><ctrl+z><ctrl+y><ctrl+y>"], ["one two|"]],
  ["Ctrl+Shift+Z too", 20, ["one two<ctrl+z><ctrl+shift+z>"], ["one two|"]],
  [
    "brings back what was typed over, still selected",
    20,
    ["one two<ctrl+shift+left>new<ctrl+z>"],
    ["one ‹|two›"],
  ],
  ["moving starts a new step", 20, ["ab<left>c<ctrl+z>"], ["a|b"]],
  [
    "Backspaces go together by word",
    20,
    ["one two<backspace><backspace><backspace><backspace><ctrl+z>"],
    ["one |"],
  ],
  ["a paste is one step", 20, ["a ", paste("b c d"), "<ctrl+z>"], ["a |"]],
]);

table("growing", [
  [
    "up to its height, then the cursor stays visible",
    9,
    ["1<ctrl+j>2<ctrl+j>3<ctrl+j>4<ctrl+j>5<ctrl+j>6"],
    ["2       ↑", "3", "4", "5", "6|"],
  ],
  [
    "signs above and below",
    9,
    [
      "1<ctrl+j>2<ctrl+j>3<ctrl+j>4<ctrl+j>5<ctrl+j>6<ctrl+j>7",
      mouse("wheel-up", 0, 0),
      mouse("wheel-down", 0, 0),
      "<up><up><up><up><up>",
    ],
    ["2|       ↑", "3", "4", "5", "6       ↓"],
  ],
]);
