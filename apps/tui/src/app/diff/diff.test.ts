/** The diff page and Git, as a person uses them. */
import { describe, expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { readComments } from "./comments.ts";
import { NO_MORE, WHOLE, withMore } from "./context.ts";
import { createTestApp, type TestApp } from "../testing.ts";

const GOLDEN = "<down><down><down><down><down><down><enter>";
const UNCOMMITTED = "<ctrl+d>o<wait>uncommitted<enter>";
const hints = (test: TestApp) => test.screen.row(test.screen.terminal.rows - 1);
const stored = async (test: TestApp, name: string) => {
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`../screens/${name}.txt`);
};
const draft = (test: TestApp) => {
  const row = test.app.overview().threads.find((each) => each.title.startsWith("Golden"))!;
  const handle = test.client.open(row.ref);
  const text = handle.draft.get();
  handle.close();
  return text;
};
/** Writes the comment that stands under the marked line. T3's formatter is loaded with the first one. */
const comment = async (test: TestApp, text: string) => {
  await test.play("i", text);
  await import("@t3tools/shared/reviewCommentFormat");
  await test.play("<enter>");
  await test.pass(0);
};

describe("screens", () => {
  it.each([
    [60, 15],
    [80, 24],
    [120, 40],
    [200, 50],
  ] as const)("uncommitted changes at %ix%i", async (columns, rows) => {
    const test = createTestApp({ size: [columns, rows] });
    await test.play(GOLDEN, UNCOMMITTED, "<down><down><down><down>");
    await stored(test, `diff-${columns}x${rows}`);
  });

  it("old and new side by side when it always should be", async () => {
    const test = createTestApp({ size: [200, 50], settings: { diffLayout: "split" } });
    await test.play(GOLDEN, UNCOMMITTED);
    await test.pass(0);
    await stored(test, "diff-split-200x50");
  });

  it("a comment, and one being written", async () => {
    const test = createTestApp();
    await test.play(GOLDEN, UNCOMMITTED, "<down><down><down>");
    await comment(test, "Bitte 日本語 prüfen, and keep the rest exact when it is paused twice.");
    await test.play("<down><down>i", "Second one");
    await stored(test, "diff-comment-80x24");
  });

  it("names Tab only while something is looked for", async () => {
    const test = createTestApp({ size: [120, 60] });
    await test.play(GOLDEN, UNCOMMITTED, "?");
    expect(test.screen.text()).toContain("find (also /)");
    expect(test.screen.text()).not.toMatch(/Tab +write/u);
    await test.play("<escape>", "/", "clock", "<tab>");
    expect(test.app.page().places()).toContain("diff:read");
  });

  it("the commit form", async () => {
    const test = createTestApp();
    await test.play(GOLDEN, UNCOMMITTED, "v", "m", "commit<enter>");
    await stored(test, "commit-80x24");
  });
});

it("comments go with the next message and leave the diff with it", async () => {
  const test = createTestApp();
  await test.play(GOLDEN, UNCOMMITTED, "<down><down><down>");
  await comment(test, "Why?");
  const [first] = readComments(draft(test));
  expect(first).toMatchObject({ path: "src/timer/timer.ts", text: "Why?", range: "-13" });
  expect(test.screen.text()).toContain("1 comment goes with your next message");

  await test.play("<down>e", " Really?");
  await test.play("<enter>");
  await test.pass(0);
  expect(readComments(draft(test)).map(({ text }) => text)).toEqual(["Why? Really?"]);
  await test.play("x");
  expect(draft(test)).toBe("");
  await test.play("<ctrl+z>");
  expect(readComments(draft(test))).toHaveLength(1);

  await test.play("<ctrl+d>", "<enter>");
  await test.pass(0);
  expect(draft(test)).toBe("");
});

it("what was begun is still there after Esc", async () => {
  const test = createTestApp();
  await test.play(GOLDEN, UNCOMMITTED, "<down><down><down>i", "half a", "<escape>i", " thought");
  expect(test.screen.text()).toContain("half a thought");
});

it("commits only what was left in, and asks before the default branch", async () => {
  const test = createTestApp();
  const row = test.app.overview().threads.find((each) => each.title.startsWith("Golden"))!;
  const git = test.client.git(row.ref);
  await test.play(GOLDEN, UNCOMMITTED, "v", "m", "commit<enter>");
  expect(test.screen.text()).toContain("3 of 4");
  // T3 writes the message when nobody does, so the bar begins there.
  expect(hints(test)).toContain("Enter write");
  await test.play("<down><down><down>");
  expect(hints(test)).toContain("Enter commit");
  await test.play("<enter>");
  expect(git.get().files.map(({ path }) => path)).toEqual(["src/timer/timer.ts"]);

  await git.switchTo("main");
  await git.run("commit");
  await test.pass(0);
  await test.play("m", "push<enter>");
  expect(test.screen.text()).toContain("Push to default branch?");
  await test.play("<enter>");
  expect(git.get().ahead).toBe(1);
  await test.play("y");
  expect(git.get().ahead).toBe(0);
});

it("a refused push says why in full and keeps the message of the commit", async () => {
  const client = createFakeClient();
  client.fake.failNext("git.commit", "The repository's pre-commit hook refused it.");
  const test = createTestApp({ client });
  await test.play(GOLDEN, UNCOMMITTED, "m", "commit<enter>", "<enter>", "fix: Uhr<enter>");
  await test.play("<enter>");
  expect(hints(test)).toContain("pre-commit hook refused it");
  await test.play("m", "commit<enter>");
  expect(test.screen.text()).toContain("fix: Uhr");
});

it("shows the last turn again when what was uncommitted is in a commit", async () => {
  const test = createTestApp();
  const row = test.app.overview().threads.find((each) => each.title.startsWith("Golden"))!;
  await test.play(GOLDEN, UNCOMMITTED, "<down>", "<escape>", "<ctrl+d>");
  expect(test.screen.row(0)).toContain("Uncommitted");
  await test.play("<escape>");
  await test.client.git(row.ref).run("commit");
  await test.play("<ctrl+d>");
  await test.pass(0);
  expect(test.screen.text()).not.toContain("Nothing is uncommitted");
  expect(test.screen.row(0)).toContain("Turn changes");
});

it("finds text in folded files too, and opens them", async () => {
  const test = createTestApp({ settings: { diffFiles: "closed" } });
  await test.play(GOLDEN, UNCOMMITTED);
  expect(test.screen.text()).not.toContain("Der Timer speichert");
  await test.play("<ctrl+f>");
  await test.pass(0);
  await test.play("timer sp");
  expect(test.screen.text()).toContain("Der Timer speichert");
  expect(test.screen.text()).toContain("1 of 1");
});

it("works with the mouse alone", async () => {
  const test = createTestApp();
  await test.play(GOLDEN, UNCOMMITTED);
  const click = async (text: string) => {
    const at = test.screen.find(text)!;
    test.screen.click(at.x, at.y);
    await test.pass(0);
  };
  await click("src/timer/timer.ts");
  expect(test.screen.text()).not.toContain("setInterval(tick");
  await click("Der Timer speichert");
  await click("i to comment on this line");
  expect(test.screen.text()).toContain("Comment on line 3 of Zeitmessung.md");
});

it("lines around a change come from the file, and never from another one", () => {
  const file = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`);
  file[9] = "new";
  file[29] = "also new";
  const patch = [
    "diff --git a/a b/a",
    "--- a/a",
    "+++ b/a",
    "@@ -9,3 +9,3 @@",
    " line 9",
    "-line 10",
    "+new",
    " line 11",
    "@@ -29,3 +29,3 @@ near",
    " line 29",
    "-line 30",
    "+also new",
    " line 31",
    "",
  ].join("\n");
  const text = `${file.join("\n")}\n`;
  const some = withMore(patch, text, { above: new Map([[1, 5]]), below: 0 })!;
  expect(some.patch).toContain("@@ -24,8 +24,8 @@\n line 24\n");
  const all = withMore(patch, text, {
    above: new Map([
      [0, WHOLE],
      [1, WHOLE],
    ]),
    below: WHOLE,
  })!;
  expect(all.parts).toEqual([0]);
  expect(all.patch.match(/^@@.*$/gmu)).toEqual(["@@ -1,40 +1,40 @@"]);
  expect(all.patch.trimEnd().split("\n")).toHaveLength(4 + 42);
  expect(withMore(patch, text.replace("line 31", "moved"), NO_MORE)).toBeNull();
});

it("stands beside the thread it was opened from, also after a filter", async () => {
  const test = createTestApp({ size: [200, 50] });
  await test.play("fgolden<enter><ctrl+d>");
  expect(test.screen.row(0)).toMatch(/Golden score timer.*changes/u);
});

it("says when the branch has no commits of its own", async () => {
  const client = createFakeClient();
  client.commits = async () => ({ ok: true, commits: [] });
  const test = createTestApp({ client, size: [100, 40] });
  await test.play("<enter><ctrl+d>", "o", "commits");
  expect(test.screen.text()).toMatch(/None to show +No commits on this branch/u);
});

it("names a turn after the words of a comment, and finds what is uncommitted first", async () => {
  const sent = [
    '<review_comment sectionId="working" sectionTitle="Uncommitted" filePath="src/timer/timer.ts" startIndex="3" endIndex="3" rangeLabel="-13">',
    "Why not a deadline?",
    "```diff",
    "-  rest: number;",
    "```",
    "</review_comment>",
  ].join("\n");
  const client = createFakeClient();
  const { open } = client;
  client.open = (ref) => {
    const handle = open(ref);
    return {
      ...handle,
      get: () => {
        const thread = handle.get();
        const entries = thread.entries.map((entry) =>
          entry.kind === "message" && entry.from === "you" ? { ...entry, text: sent } : entry,
        );
        return { ...thread, entries };
      },
    };
  };
  const test = createTestApp({ client, size: [120, 40] });
  await test.play(GOLDEN, UNCOMMITTED, "o");
  expect(test.screen.text()).toMatch(/Last turn +Why not a deadline\?/u);
  await test.play("uncommitted");
  expect(test.screen.text()).toMatch(/▎ +Git +(?:✓ )?Uncommitted/u);
});
