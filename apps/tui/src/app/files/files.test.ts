/** The files of a thread, as a person uses them. */
// oxlint-disable effecttsgo/node-builtin-import -- a small program stands in for the editor
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { readComments } from "../diff/comments.ts";
import { createTestApp, type TestApp } from "../testing.ts";
import { merge } from "./merge.ts";
import { filesNamed } from "./references.ts";

const GOLDEN = "<down><down><down><down><down><enter>";
const timer = `${GOLDEN}<ctrl+p>timer.ts<enter>`;
const stored = async (test: TestApp, name: string) => {
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/${name}.txt`);
};
const play = async (test: TestApp, ...steps: ReadonlyArray<string>) => {
  for (const step of steps) {
    for (const part of step.split(/(?=<enter>)/u)) {
      await test.play(part);
      // The list of names and the search wait a moment for the next letter.
      await test.pass(200);
    }
  }
};
const draft = (test: TestApp) => {
  const row = test.app.overview().threads.find((each) => each.title.startsWith("Golden"))!;
  const handle = test.client.open(row.ref);
  const text = handle.draft.get();
  handle.close();
  return text;
};

/** An editor that writes this and leaves. */
const before = process.env.EDITOR;
function editor(script: string): void {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-editor-"));
  const path = NodePath.join(folder, "edit");
  NodeFS.writeFileSync(path, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  delete process.env.VISUAL;
  process.env.EDITOR = path;
}
afterEach(() => {
  if (before === undefined) delete process.env.EDITOR;
  else process.env.EDITOR = before;
});

describe("screens", () => {
  it.each([
    [60, 15],
    [80, 24],
    [120, 40],
    [200, 50],
  ] as const)("the pick and a file at %ix%i", async (columns, rows) => {
    const test = createTestApp({ size: [columns, rows] });
    await play(test, GOLDEN, "<ctrl+p>");
    await stored(test, `files-${columns}x${rows}`);
    await play(test, "timer.ts<enter>", "<down>");
    await stored(test, `file-${columns}x${rows}`);
  });
});

it("goes into folders while typing, and looks inside files with Tab", async () => {
  const test = createTestApp();
  await play(test, GOLDEN, "<ctrl+p>", "src/");
  expect(test.screen.text()).toContain("src/timer/");
  await play(test, "ti", "<down><down><enter>");
  expect(test.screen.text()).toContain("❯ src/timer/");
  await play(test, "<escape><ctrl+p>", "deadline<tab>");
  expect(test.screen.text()).toContain("timer.ts:2");
  await play(test, "<enter>");
  expect(test.screen.text()).toContain("Find  1 of 1");
});

it("a comment on a line goes with the next message", async () => {
  const test = createTestApp();
  await play(test, timer, "<down>i", "Kann das negativ werden?");
  await import("@t3tools/shared/reviewCommentFormat");
  await play(test, "<enter>");
  await test.pass(0);
  expect(readComments(draft(test))).toMatchObject([
    { path: "src/timer/timer.ts", range: "L2", text: "Kann das negativ werden?" },
  ]);
  expect(test.screen.text()).toContain("goes with your next message");
  await play(test, "<down>x");
  expect(draft(test)).toBe("");
});

describe("the editor", () => {
  it("saves what it wrote, and takes it back", async () => {
    const test = createTestApp();
    editor('echo "// neu" >> "$1"');
    await play(test, timer, "e");
    await expect.poll(() => test.screen.text()).toContain("// neu");
    await play(test, "<ctrl+z>");
    await test.pass(0);
    expect(test.screen.text()).not.toContain("// neu");
    expect(test.screen.text()).toContain("Edit of timer.ts undone.");
  });

  it("never changes the file on the disk from another page", async () => {
    const client = createFakeClient();
    const written = vi.spyOn(client, "writeFile");
    const test = createTestApp({ client });
    editor('echo "// neu" >> "$1"');
    await play(test, timer, "e");
    await expect.poll(() => test.screen.text()).toContain("timer.ts is saved.");
    await play(test, "<escape>", "<ctrl+z>");
    await test.pass(0);
    expect(written).toHaveBeenCalledTimes(1);
    await play(test, "<ctrl+p>timer.ts<enter>", "<ctrl+z>");
    expect(test.screen.text()).toContain("before you went somewhere else");
    expect(written).toHaveBeenCalledTimes(1);
    await play(test, "y");
    await test.pass(0);
    expect(test.screen.text()).not.toContain("// neu");
  });

  it("offers a new file first when nothing resembles the name", async () => {
    const test = createTestApp();
    await play(test, timer, "<ctrl+p>", "qqq");
    await test.pass(200);
    expect(test.screen.text()).toMatch(/▎ *New file qqq/u);
    await play(test, "<ctrl+u>", "mer.t");
    await test.pass(200);
    expect(test.screen.text()).not.toMatch(/▎ *New file/u);
  });

  it("asks when somebody else changed the file, and can keep both", async () => {
    const client = createFakeClient();
    const test = createTestApp({ client });
    editor('echo "// mine" >> "$1"');
    await play(test, timer);
    client.fake.changeFileBehind(
      "src/timer/timer.ts",
      "// theirs\nexport function remaining(timer: Timer, now: number) {\n  return timer.deadline - now;\n}\n",
    );
    await play(test, "e");
    await expect.poll(() => test.screen.text()).toContain("was changed while you edited it");
    expect(test.screen.text()).toContain("fit together");
    await play(test, "3");
    await test.pass(0);
    expect(test.screen.text()).toContain("// theirs");
    expect(test.screen.text()).toContain("// mine");
  });
});

it("stays at the line somebody reads when the file changes", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client });
  await play(test, timer, "<down>");
  client.fake.changeFileBehind(
    "src/timer/timer.ts",
    "// a\n// b\nexport function remaining(timer: Timer, now: number) {\n  return timer.deadline - now;\n}\n",
  );
  await play(test, "<ctrl+k>", "read the file again<enter>");
  expect(test.screen.text()).toContain("Line 4 of 5");
  expect(test.screen.text()).toContain("just changed");
});

it.each<[base: string, mine: string, theirs: string, text: string, marks: boolean]>([
  ["a\nb\nc\nd", "a\nB\nc\nd", "a\nb\nc\nD", "a\nB\nc\nD", false],
  ["a\nb\nc\nd", "a\nb\nc\nD", "A\nb\nc\nd", "A\nb\nc\nD", false],
  ["a\nb", "a\nx", "a\ny", "a\n<<<<<<< yours\nx\n=======\ny\n>>>>>>> the agent's", true],
  ["a\nb", "a\nx", "a\nx", "a\nx", false],
])("merges %j, %j and %j", (base, mine, theirs, text, marks) => {
  expect(merge(base, mine, theirs)).toEqual({ text, marks });
});

it("finds the files a text names", () => {
  expect(
    filesNamed(
      "Siehe `src/clock.ts:12` und [die Uhr](src/useClock.ts#L7), nicht `npm test` oder https://a.de/b.ts. /home/m/x.ts:3",
    ),
  ).toEqual([
    { path: "src/clock.ts", line: 12 },
    { path: "src/useClock.ts", line: 7 },
    { path: "/home/m/x.ts", line: 3 },
  ]);
});
