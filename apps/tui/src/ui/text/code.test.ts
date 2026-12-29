import { expect, it } from "vite-plus/test";

import { highlight, languageOf } from "./code.ts";

const marks = (text: string, language: string) =>
  highlight(text, language)
    .spans.filter((span) => span.style)
    .map((span) => `${span.style!.ink}: ${span.text}`);

it.each([
  [
    "ts",
    'const url = "http://x"; // why',
    ["keyword: const", 'string: "http://x"', "comment: // why"],
  ],
  ["ts", "state.default = a.return", []],
  ["rust", "fn first<'a>(x: &'a str) {}", ["keyword: fn"]],
  ["sh", "echo ${#list} # count", ["comment: # count"]],
  ["sql", "SELECT a FROM b -- all", ["keyword: SELECT", "keyword: FROM", "comment: -- all"]],
  ["nothing", "const a = 1", []],
])("colours %s: %s", (language, text, wanted) => {
  expect(marks(text, language)).toEqual(wanted);
});

it("carries an open comment to the next line", () => {
  const first = highlight("a(); /* one", "ts");
  const second = highlight("two */ b();", "ts", first.state);
  expect(second.spans[0]).toEqual({ text: "two */", style: { ink: "comment" } });
  expect(second.state).toBeNull();
});

it("knows a language by the file", () => {
  expect(languageOf("src/clock/useMatchClock.tsx")).toBe("tsx");
  expect(languageOf("Makefile")).toBe("makefile");
  expect(languageOf("photo.png")).toBe("");
});
