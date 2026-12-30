// oxlint-disable effecttsgo/node-builtin-import -- the settings are a real file
import { expect, it } from "vite-plus/test";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { settingsFile } from "../settings.ts";
import { createTestApp } from "../testing.ts";

const marked = (test: ReturnType<typeof createTestApp>) =>
  test.screen.text().split("\n")[test.screen.find("▎")!.y]!;
const hints = (test: ReturnType<typeof createTestApp>) =>
  test.screen.row(test.screen.terminal.rows - 1);
const to = async (test: ReturnType<typeof createTestApp>, name: string) => {
  if (test.app.page().key !== "keys") await test.play("<ctrl+k>change keys<enter>");
  await test.play("<home>");
  for (let at = 0; at < 200 && !marked(test).includes(name); at += 1) await test.play("<down>");
  if (!marked(test).includes(name)) throw new Error(test.screen.text());
};

it("gives an action another key, says it everywhere, and gives the usual one back", async () => {
  const test = createTestApp({ size: [110, 40] });
  await to(test, "Settle thread");
  await test.play("<enter>y");
  expect(marked(test)).toMatch(/yours +y/u);
  await test.play("<escape><home>");
  expect(hints(test)).toContain("y settle");
  const row = test.app.target()!;
  await test.play("s");
  expect(test.app.rowOf(row.ref)?.shelf).toBe("active");
  await to(test, "Settle thread");
  await test.play("x");
  expect(test.settings().keys).toEqual({});
  await test.play("<ctrl+z>");
  expect(test.settings().keys).toEqual({ "thread.settle": "y" });
});

it("refuses with the reason what a terminal cannot tell apart or what always works", async () => {
  const test = createTestApp({ size: [110, 40] });
  await to(test, "New thread ");
  await test.play("<enter>x");
  expect(hints(test)).toContain("where letters are text");
  await test.play("<ctrl+a>");
  expect(hints(test)).toContain("in the text of the box");
  await test.play("<ctrl+k>");
  expect(hints(test)).toContain("always does the same");
  await test.play("<alt+x>");
  expect(hints(test)).toContain("Alt cannot be used");
  expect(test.screen.text()).toContain("press a key");
  // The same in a terminal of the old kind.
  await test.play("<escape>x");
  expect(hints(test)).toContain("Alt cannot be used");
  await test.play("<enter>");
  await test.play("<escape>");
  expect(test.settings().keys).toEqual({});
  await to(test, "All keys");
  await test.play("<enter>");
  expect(hints(test)).toContain("a way back");
});

it("names who has the key already, and swaps the two", async () => {
  const test = createTestApp({ size: [110, 40] });
  await to(test, "Settle thread");
  await test.play("<enter>z");
  expect(test.screen.text()).toContain("already is “Snooze");
  await test.play("<down><enter>");
  expect(test.settings().keys).toEqual({});
  await test.play("<enter>z1");
  expect(test.settings().keys).toEqual({ "thread.settle": "z", "thread.snooze": "s" });
});

it("swaps only where both can be reached afterwards", async () => {
  const test = createTestApp({ size: [110, 40] });
  // A letter would be text in the box, and `^N` starts a thread from there too.
  await to(test, "Settle thread");
  await test.play("<enter><ctrl+n>");
  expect(test.screen.text()).toContain("already is “New thread");
  expect(test.screen.text()).toContain("cannot have s for it");
  expect(test.screen.text()).not.toContain("Swap:");
  await test.play("1<escape>");
  expect(test.settings().keys).toEqual({});
});

it("gives the usual key back also to who had taken it", async () => {
  const test = createTestApp({ size: [110, 40] });
  await to(test, "Settle thread");
  await test.play("<enter>z1");
  await to(test, "Settle thread");
  await test.play("x");
  expect(test.settings().keys).toEqual({});
  await test.play("<ctrl+z>");
  expect(Object.keys(test.settings().keys)).toHaveLength(2);
});

it("does not let a file written by hand take the ways out", async () => {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-tui-keys-"));
  try {
    const config = NodePath.join(folder, "config");
    NodeFS.mkdirSync(config, { recursive: true });
    const path = NodePath.join(config, "settings.json");
    const keys = {
      "app.commands": "q",
      "page.back": "f9",
      "page.enter": "ctrl+y",
      "app.keys": "f8",
      "terminal.toggle": "t",
      "thread.settle": "ctrl+k",
      "app.quit": "ctrl+y",
    };
    NodeFS.writeFileSync(path, JSON.stringify({ keys }));
    const test = createTestApp({ size: [110, 40], file: settingsFile(folder) });
    await test.play("<home><ctrl+k>change keys<enter>");
    expect(test.app.page().key).toBe("keys");
    const of = (id: string) => test.app.table.keysOf(test.app.table.find(id)!);
    expect(of("page.back")).toEqual(["escape"]);
    expect(of("page.enter")).toEqual(["enter"]);
    expect(of("app.keys")).toEqual(["?", "f1"]);
    expect(of("terminal.toggle")).toEqual(["ctrl+t"]);
    expect(of("app.quit")).toEqual(["ctrl+y"]);

    const resting = settingsFile(folder, true);
    expect(resting.read().keysRest).toBe(true);
    resting.write({ ...resting.read(), bell: true });
    expect(settingsFile(folder).read()).toMatchObject({ keys, keysRest: false, bell: true });

    NodeFS.writeFileSync(path, '{ "keys": {,');
    const broken = settingsFile(folder);
    expect(broken.problem).toContain("cannot be read");
    broken.write(broken.read());
    expect(NodeFS.readFileSync(path.replace(".json", ".broken.json"), "utf8")).toContain("{,");
  } finally {
    NodeFS.rmSync(folder, { recursive: true, force: true });
  }
});

it("finds an action by its name or its key", async () => {
  const test = createTestApp({ size: [110, 40] });
  await test.play("<ctrl+k>change keys<enter>", "f^d");
  expect(marked(test)).toMatch(/diff.*\^D/iu);
  await test.play("<ctrl+u>settle th<enter>y");
  expect(test.settings().keys).toEqual({ "thread.settle": "y" });
});

it("offers keys for the places in the list, which go by how it is sorted and filtered", async () => {
  const test = createTestApp({ size: [110, 40] });
  await test.play("<ctrl+k>go to thread 2");
  expect(test.screen.text()).not.toMatch(/Go to thread \d/u);
  await test.play("<escape>");
  await to(test, "Go to thread 2");
  await test.play("<enter><f6>");
  await to(test, "Go to thread 9");
  await test.play("<enter><f9>", "<escape><home>");
  const [, second] = test.app.listed();
  await test.play("<f6>");
  expect(test.app.openKey()).toBe(second!.key);
  await test.play("<ctrl+k>go to thread");
  expect(test.screen.text()).toMatch(/Go to thread 2 +F6/iu);
  expect(test.screen.text()).not.toContain("Go to thread 3");
  await test.play("<escape><escape><escape>", "/scoreboard<tab>");
  const found = test.app.listed();
  expect(found.length).toBeLessThan(9);
  await test.play("<f9>");
  expect(hints(test)).toContain(`The list has only ${found.length} threads.`);
  await test.play("<f6>");
  expect(test.app.openKey()).toBe(found[1]!.key);
});
