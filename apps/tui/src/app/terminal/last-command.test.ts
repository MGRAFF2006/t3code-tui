import { expect, it } from "vite-plus/test";
import { lastCommand, withoutEmpty } from "./last-command.ts";

it.each([
  [
    "a prompt with the folder",
    ["ada@pi:~/a$ ls", "x", "ada@pi:~/a$ make", "ok", "", "ada@pi:~/a$"],
    [2, 3],
  ],
  ["empty prompts between", ["❯ make", "ok", "❯", "❯"], [0, 1]],
  ["a row above the prompt", ["~/a on main", "❯ make", "ok", "~/a on main", "❯ "], [1, 2]],
  ["a sign after the name", ["➜  a git:(main) ls", "x", "➜  a git:(main)"], [0, 1]],
  ["something typed already", ["$ ls", "x", "$ mak"], [0, 1]],
  ["nothing done yet", ["Welcome", "$"], null],
  ["a program that still runs", ["$ make", "compiling", ""], null],
] as const)("finds the last command after %s", (_, rows, found) => {
  expect(lastCommand(rows, rows.length - 1)).toEqual(found);
});

it("leaves out empty rows around the text, not in it", () => {
  expect(withoutEmpty(["", "a", " ", "b", ""], [0, 9])).toEqual([1, 3]);
  expect(withoutEmpty(["", " "], [0, 1])).toBeNull();
});
