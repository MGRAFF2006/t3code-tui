/** The files of a thread, as a person uses them. */
// oxlint-disable effecttsgo/node-builtin-import -- a small program stands in for the editor
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { readComments } from "../diff/comments.ts";
import { createTestApp, type TestApp } from "../testing.ts";
import { asPng, wordsOfPdf } from "./helpers.ts";
import { merge } from "./merge.ts";
import { openFile } from "./open.ts";
import { filesNamed } from "./references.ts";
import { settingsFile, settingsInMemory } from "../settings.ts";
import { placeFor } from "./rescue.ts";
import { unsavedTexts } from "./unsaved.ts";
import { noteUnsaved } from "./waiting.ts";

const GOLDEN = "<down><down><down><down><down><down><enter>";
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
const golden = (test: TestApp) =>
  test.app.overview().threads.find((each) => each.title.startsWith("Golden"))!.ref;
const draft = (test: TestApp) => {
  const handle = test.client.open(golden(test));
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

  it("a mistyped name marks the file that is close, and a new one stands last", async () => {
    const client = createFakeClient();
    const { findFiles } = client;
    client.findFiles = (ref, words) =>
      findFiles(ref, words.replace("tiimer", "timer").replace("reademe", "README"));
    for (const name of ["tiimer.ts", "reademe"]) {
      const test = createTestApp({ client });
      await play(test, timer, "<ctrl+p>", name);
      await test.pass(200);
      const lines = test.screen.text().split("\n");
      const marked = lines.findIndex((line) => line.startsWith("▎"));
      expect(lines[marked]).toMatch(/timer\.ts|README/u);
      expect(lines.findIndex((line) => line.includes(`New file ${name}`))).toBeGreaterThan(marked);
    }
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

  describe("keeps the text that could not be saved", () => {
    const path = "src/timer/timer.ts";
    const textOf = async (client: ReturnType<typeof createFakeClient>, test: TestApp) => {
      const file = await client.readFile(golden(test), path);
      return file.ok ? file.file.text : null;
    };
    /** Edits while somebody else writes the file, and decides later. */
    const putOff = async (test: TestApp, client: ReturnType<typeof createFakeClient>) => {
      await play(test, timer);
      client.fake.changeFileBehind(path, "// theirs\n");
      await play(test, "e");
      await expect.poll(() => test.screen.text()).toContain("was changed while you edited it");
      await play(test, "n");
      expect(test.screen.text()).toContain("Your text is kept, e goes on.");
    };

    it("for the next start, until it is saved", async () => {
      const client = createFakeClient();
      const first = createTestApp({ client });
      editor('echo "// mine" >> "$1"');
      await putOff(first, client);

      // Nothing is asked of the first one any more: it may have been killed.
      const next = createTestApp({ client, file: first.file });
      await play(next, timer, "e");
      await expect.poll(() => next.screen.text()).toContain("was changed while you edited it");
      await play(next, "1");
      await next.pass(0);
      expect(await textOf(client, next)).toContain("// mine");

      const last = createTestApp({ client, file: first.file });
      editor("exit 0");
      await play(last, timer, "e");
      await expect.poll(() => last.screen.text()).toContain("Nothing was changed.");
    });

    it("until somebody drops it on purpose", async () => {
      const client = createFakeClient();
      const test = createTestApp({ client });
      editor('echo "// mine" >> "$1"');
      await putOff(test, client);
      await play(test, "m", "go on with my");
      expect(test.screen.text()).toContain("Go on with my text");
      await play(test, "<ctrl+u>drop my text<enter>", "n");
      expect(unsavedTexts(test.app, golden(test)).look(path)).not.toBeNull();
      await play(test, "m", "drop my text<enter>", "y");
      expect(unsavedTexts(test.app, golden(test)).look(path)).toBeNull();
      expect(test.screen.text()).not.toContain("not saved");
    });

    it("and stands in a list, in the names, and there again after ^Z", async () => {
      const client = createFakeClient();
      const test = createTestApp({ client });
      editor('echo "// mine" >> "$1"');
      await putOff(test, client);
      await play(test, "<escape>", "<ctrl+p>");
      expect(test.screen.text()).toMatch(/timer\.ts +your edit is not saved/u);
      await play(test, "<escape>", "<ctrl+k>", "not saved<enter>");
      expect(test.screen.text()).toContain("Unsaved edits");
      await play(test, "<enter>", "e", "1");
      await test.pass(0);
      expect(await textOf(client, test)).toContain("// mine");
      expect(unsavedTexts(test.app, golden(test)).has(path)).toBe(false);
      await play(test, "<ctrl+z>");
      await test.pass(0);
      expect(test.screen.text()).toContain("undone. Your text is kept, e goes on.");
      expect(await textOf(client, test)).not.toContain("// mine");
      expect(unsavedTexts(test.app, golden(test)).look(path)?.text).toContain("// mine");
    });

    it("when the client was killed while the editor was open", async () => {
      const file = settingsFile(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-kept-")));
      const { app } = createTestApp({ file });
      const unsaved = unsavedTexts(app, golden(createTestApp()));
      const place = placeFor(app, path, "before", unsaved.opened(path, "before"));
      NodeFS.writeFileSync(place.path, "after");
      noteUnsaved(app);
      expect(unsaved.look(path)).toBeNull();
      const about = `${NodePath.dirname(place.path)}.json`;
      const note = JSON.parse(NodeFS.readFileSync(about, "utf8")) as object;
      NodeFS.writeFileSync(about, JSON.stringify({ ...note, client: "999999999-1" }));
      const next = createTestApp({ file });
      noteUnsaved(next.app);
      expect(unsaved.look(path)).toMatchObject({ text: "after", base: "before" });
      expect(NodeFS.readdirSync(file.kept.folder!)).toEqual([]);
      await next.pass(0);
      expect(next.screen.text()).toContain("1 edit of a file is not saved.");
    });

    it("beside the one of another window", async () => {
      const client = createFakeClient();
      const one = createTestApp({ client });
      const two = createTestApp({ client, file: one.file });
      // The second window is in its editor already when the first one keeps its text.
      const [slow, fast] = [unsavedTexts(two.app, golden(two)), unsavedTexts(one.app, golden(one))];
      expect(slow.look(path)).toBeNull();
      fast.keep(path, "one", "");
      slow.keep(path, "two", "");
      expect(fast.look(path)?.text).toBe("two");
      fast.drop(path);
      expect(slow.look(path)?.text).toBe("one");
      slow.drop(path);
      expect(fast.look(path)).toBeNull();
    });

    it("also from an editor that was killed, but not from one that was told to drop it", async () => {
      const test = createTestApp();
      const unsaved = unsavedTexts(test.app, golden(test));
      editor('echo "// dropped" >> "$1"; exit 1');
      await play(test, timer, "e");
      await expect.poll(() => test.screen.text()).toContain("did not end well");
      expect(unsaved.look(path)).toBeNull();
      // As nano does it, and as one that knows nothing of signals.
      for (const [script, left] of [
        ['echo "// beside" > "$1.save"; exit 1', "// beside\n"],
        ['echo "// in it" > "$1"; kill -KILL $$', "// in it\n"],
      ] as const) {
        editor(script);
        await play(test, "e");
        await expect.poll(() => unsaved.look(path)?.text).toBe(left);
        await expect.poll(() => test.screen.text()).toContain("Your text is kept, e goes on.");
      }
    });

    it("and says so when the disk does not take it", async () => {
      const file = settingsInMemory();
      const full = { ...file, kept: { ...file.kept, write: () => "The disk is full." } };
      const test = createTestApp({ file: full });
      const unsaved = unsavedTexts(test.app, golden(test));
      expect(unsaved.keep(path, "mine", "")).toContain("gone when you quit");
      expect(unsaved.look(path)?.text).toBe("mine");
      expect(
        unsavedTexts(createTestApp().app, golden(test)).keep(path, "x".repeat(2e7), ""),
      ).toContain("too large");
    });
  });
});

it("reads a file that could not be opened as soon as its machine is back", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client });
  await play(test, GOLDEN);
  const ref = golden(test);
  client.fake.disconnect(ref.environmentId);
  openFile(test.app, ref, { path: "src/timer/timer.ts", line: null });
  await test.pass(500);
  expect(test.screen.text()).toContain("not connected");
  client.fake.reconnect(ref.environmentId);
  // Sooner than the page would look again by itself.
  await test.pass(1_000);
  expect(test.screen.text()).toContain("export function remaining");
  expect(test.screen.text()).not.toContain("not connected");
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

describe("programs of this computer", () => {
  const path = process.env.PATH;
  const program = (name: string, script: string) => {
    const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-helper-"));
    NodeFS.writeFileSync(NodePath.join(folder, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    process.env.PATH = `${folder}:${path}`;
  };
  afterEach(() => {
    process.env.PATH = path;
  });

  it("read a PDF, and what they print is text and no Markdown", async () => {
    program("pdftotext", "cat; printf '\\n# two *stars*\\f\\f'");
    expect(await wordsOfPdf(Buffer.from("one"))).toBe("one\n\\# two \\*stars\\*");
    program("pdftotext", "echo half; exit 1");
    expect(await wordsOfPdf(Buffer.from("one"))).toBeNull();
  });

  it("get no way to open anything but the picture", async () => {
    program("ffmpeg", 'cat > /dev/null; echo "$@"');
    const options = Buffer.from((await asPng("a.jpg", Buffer.from("x")))!).toString();
    expect(options).toContain("-protocol_whitelist pipe -f jpeg_pipe -i pipe:0");
    expect(await asPng("a.mp4", Buffer.from("x"))).toBeNull();
  });
});
