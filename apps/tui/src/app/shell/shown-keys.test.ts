/** A key that stands in the last row does something there. */
import { describe, expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";

type Test = ReturnType<typeof createTestApp>;
const SIZE = [110, 34] as const;

const NAMES: Readonly<Record<string, string>> = {
  Enter: "enter",
  Esc: "escape",
  Tab: "tab",
  "Shift+Tab": "shift+tab",
  Space: "space",
  "↑": "up",
  "↓": "down",
  "←": "left",
  "→": "right",
};
/** `↑↓`, `n p` and `^C^C` are several. One of them can be at its end. */
const keysIn = (text: string): ReadonlyArray<string> =>
  (text.match(/Shift\+Tab|[A-Z][a-z]+|\^.|\S/gu) ?? []).map(
    (name) =>
      NAMES[name] ?? name.replace(/^\^(.)$/u, (_, letter) => `ctrl+${letter.toLowerCase()}`),
  );

/** What stands in bold in the last row. */
function shown(test: Test): ReadonlyArray<ReadonlyArray<string>> {
  const y = SIZE[1] - 1;
  const found: Array<string> = [];
  let word = "";
  for (let x = 0; x < SIZE[0]; x += 1) {
    const { text, bold } = test.screen.cell(x, y);
    if (bold) word += text;
    else if (word !== "") {
      found.push(word.trim());
      word = "";
    }
  }
  return found.map(keysIn);
}
/** Everything a key could have changed. */
const state = (test: Test) =>
  [test.screen.snapshot(), test.screen.copied.length, test.hasQuit(), test.app.page().key].join();

const PLACES: Readonly<Record<string, ReadonlyArray<string>>> = {
  list: ["j", "j"],
  "ticked threads": ["j", "v"],
  "a heading": ["g", "<up>"],
  snooze: ["j", "z"],
  menu: ["j", "m"],
  rename: ["j", "r"],
  reading: ["<ctrl+k>golden<enter>", "<escape>"],
  writing: ["<ctrl+k>golden<enter>", "words"],
  "an approval": ["<ctrl+k>keyboard control<enter>"],
  "a question": ["<ctrl+k>which date<enter>"],
  "new thread": ["<ctrl+n>"],
  options: ["<ctrl+n>", "<ctrl+o>"],
  palette: ["<ctrl+k>"],
  diff: ["<ctrl+k>golden<enter>", "<ctrl+d>"],
  commit: ["<ctrl+k>golden<enter>", "<ctrl+d>", "<ctrl+k>commit<enter>"],
  settings: ["<ctrl+k>settings<enter>"],
  machines: ["<ctrl+k>machines<enter>"],
  "a machine": ["<ctrl+k>machines<enter>", "<enter>"],
  projects: ["<ctrl+k>projects<enter>"],
  "pull requests": ["<ctrl+k>pull requests<enter>"],
};

const at = async (steps: ReadonlyArray<string>) => {
  const test = createTestApp({ size: SIZE });
  for (const step of steps) {
    await test.play(step);
    await test.pass(500);
  }
  return test;
};

it.each(Object.entries(PLACES))("in %s", async (_, steps) => {
  const nothing: Array<string> = [];
  for (const keys of shown(await at(steps))) {
    let does = false;
    for (const key of new Set(keys)) {
      const test = await at(steps);
      const before = state(test);
      await test.play(`<${key}>`);
      await test.pass(500);
      does ||= state(test) !== before;
      if (does) break;
    }
    if (!does) nothing.push(keys.join(" "));
  }
  expect(nothing).toEqual([]);
});

describe("the key at the right", () => {
  it("does something on every page and in every sheet that ^K leads to", async () => {
    const nothing: Array<string> = [];
    let test = await at(["j"]);
    const isBack = () => test.app.isFree() && test.app.page().key === "threads";
    const ids = test.app.table.all
      .filter((action) => action.name !== undefined && action.danger !== true)
      .map(({ id }) => id);
    for (const id of ids) {
      if (!isBack()) test = await at(["j"]);
      const action = test.app.table.find(id)!;
      if (id === "app.quit" || test.app.table.possible(action) !== true) continue;
      test.app.anyway(() => action.run(test.app));
      await test.pass(500);
      const [key] = shown(test).at(-1) ?? [];
      if (key === undefined || isBack()) continue;
      const before = state(test);
      await test.play(`<${key}>`);
      await test.pass(500);
      if (state(test) === before) nothing.push(`${id}: ${key}`);
      for (let step = 0; step < 4 && !isBack(); step += 1) await test.play("<escape>");
    }
    expect(nothing).toEqual([]);
  });
});
