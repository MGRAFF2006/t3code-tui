import { expect, it } from "vite-plus/test";
import { printable } from "./printable.ts";

it("leaves nothing in a text that a terminal would act on", () => {
  const evil = "\x1b]52;c;ZXZpbA==\x07 \x1b[31mred\x1b[0m \x9b2J ü 🥋\ttab\r\nnext";
  expect(printable(evil)).toBe(
    String.raw`\x1b]52;c;ZXZpbA==\x07 red \x9b2J ü 🥋` + "\ttab" + String.raw`\x0d` + "\nnext",
  );
});
