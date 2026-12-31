/** What somebody typed outlives a look at something else and the end of the program, wherever it was typed. */
import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../client/fake.ts";
import { createTestApp, type TestApp } from "./testing.ts";

const SIZE = [100, 40] as const;
const GOLDEN = "<ctrl+k>golden<enter>";
const DIFF = "<ctrl+d>o<wait>uncommitted<enter>";
const COMMIT = "<ctrl+k>commit<enter>";
/** The list begins where it was left. */
const PULL = "<ctrl+k>pull requests<enter><home>";
const UNFINISHED = "<ctrl+k>comments not finished<enter>";
const BEGUN = "the clock can";

const start = (before?: TestApp) =>
  createTestApp({
    size: SIZE,
    ...(before ? { client: before.client, file: before.file } : { client: createFakeClient() }),
  });
const play = async (test: TestApp, steps: ReadonlyArray<string>) => {
  for (const step of steps) {
    await test.play(step);
    // The names of files wait a moment for the next letter.
    await test.pass(200);
  }
};

const PLACES: ReadonlyArray<readonly [name: string, way: ReadonlyArray<string>]> = [
  ["a comment on a change", [GOLDEN, DIFF, "<down><down><down>i"]],
  ["a comment on a file", [GOLDEN, "<ctrl+p>", "timer.ts", "<enter>", "<home><down>i"]],
  ["the message of a commit", [GOLDEN, COMMIT, "<enter>"]],
  ["a comment on a pull request", [PULL, "<down>", "<enter>", "<tab>"]],
  ["a reply on a pull request", [PULL, "<enter>", "GppGp", "<tab>"]],
  [
    "a comment on a line of a pull request",
    [PULL, "<down>", "<enter>", "<ctrl+d>", "<down><down><down>i"],
  ],
  ["the summary of a review", [PULL, "<down>", "<enter>", "m<wait>submit<enter><tab>"]],
  ["the name of a thread", [GOLDEN, "<ctrl+k>rename thread<enter>"]],
  ["the title of a pull request", [GOLDEN, "<ctrl+k>create pull request<enter>", "2", "<enter>"]],
  ["the text of an issue", ["<ctrl+k>new issue<enter>", "<down><down><down><enter>"]],
  [
    "the prompt of a scheduled task",
    ["<ctrl+k>scheduled tasks<enter>", "G<enter>", "<down><down><enter>"],
  ],
  [
    "the command of a script",
    [GOLDEN, "<ctrl+k>project scripts<enter>", "G<enter>", "<down><enter>"],
  ],
  ["when a thread comes back", ["<ctrl+k>member<enter>", "<escape>z", "5"]],
];

const outlives = async (way: ReadonlyArray<string>, leave: string) => {
  const first = start();
  await play(first, [...way, BEGUN]);
  expect(first.screen.text()).toContain(BEGUN);
  await play(first, [leave]);
  const again = start(first);
  await play(again, way);
  expect(again.screen.text()).toContain(BEGUN);
};

it.each(["<ctrl+g>", "<ctrl+n>", "<ctrl+t>", "<ctrl+d>", "<escape>", "<ctrl+q>"])(
  "a comment on a change outlives %s and the end of the program",
  (leave) => outlives(PLACES[0]![1], leave),
);
it.each(PLACES)("%s outlives ^K and the end of the program", (_, way) => outlives(way, "<ctrl+k>"));

it("a comment that was begun waits at its line, says so, and goes on there", async () => {
  const first = start();
  await play(first, [GOLDEN, DIFF, "<down><down><down>i", BEGUN, "<ctrl+k>", "<escape>"]);
  const test = start(first);
  await play(test, [GOLDEN, DIFF]);
  expect(test.screen.text()).toContain("1 not finished");
  expect(test.screen.text()).toContain(BEGUN);
  await play(test, [UNFINISHED, "<enter>", " jump"]);
  expect(test.screen.text()).toContain(`❯ ${BEGUN} jump`);
  await import("@t3tools/shared/reviewCommentFormat");
  await play(test, ["<enter>"]);
  expect(test.screen.text()).toContain("1 comment goes with your next message");
  expect(test.screen.text()).not.toContain("not finished");
});

it("the words of a comment stay in reach when its line is gone", async () => {
  const test = start();
  await play(test, [GOLDEN]);
  const { environmentId, threadId } = test.app.page().thread!()!;
  const about = { path: "gone.ts", start: 3, end: 3, range: "+4", quote: "+gone", instead: null };
  const name = `comment:${threadId}:diff:${JSON.stringify(about)}`;
  test.client.lineDraft(environmentId, name).set(BEGUN);
  await play(test, [DIFF, UNFINISHED, "<enter>"]);
  expect(test.screen.text()).toContain(`You wrote: ${BEGUN}`);
  await play(test, ["1", "<escape>"]);
  expect(test.screen.text()).toContain(`gone.ts, +4: ${BEGUN}`);
  expect(test.client.lineDraft(environmentId, name).get()).toBe("");
});

it("the page of a pull request leads to a comment that was begun in its changes", async () => {
  const page = [PULL, "<down>", "<enter>"];
  const first = start();
  await play(first, [...page, "<ctrl+d>", "<down><down><down>i", BEGUN, "<ctrl+g>"]);
  const test = start(first);
  await play(test, page);
  expect(test.screen.text()).toContain("1 not finished");
  await play(test, [UNFINISHED, "<enter>", " jump"]);
  expect(test.screen.text()).toContain(`❯ ${BEGUN} jump`);
  await play(test, ["<enter>"]);
  expect(test.screen.text()).toContain("You, not submitted yet");
  expect(test.screen.text()).not.toContain("not finished");
});

it("a form keeps what it was given, and begins anew when asked", async () => {
  const way = [GOLDEN, "<ctrl+k>project scripts<enter>", "G<enter>"];
  const first = start();
  await play(first, [...way, "<enter>", "Lint<enter>"]);
  const test = start(first);
  await play(test, way);
  expect(test.screen.text()).toMatch(/Name +Lint/u);
  await play(test, ["<end><up><enter>"]);
  expect(test.screen.text()).toMatch(/Name +not written yet/u);
  expect(test.screen.text()).not.toContain("Start over");
});

it("keeps no code that lets a machine in", async () => {
  const test = start();
  await play(test, ["<ctrl+k>pair<enter>", "https://x.example/pair#token=SECRET", "<escape>"]);
  const all = test.client.lineDrafts("-" as never, "").get();
  expect(JSON.stringify(all)).not.toContain("SECRET");
});

it.each([
  ["a change", [GOLDEN, DIFF, "<down><down><down>"]],
  ["a file", [GOLDEN, "<ctrl+p>", "timer.ts", "<enter>", "<home><down>"]],
  ["a pull request", [PULL, "<down>", "<enter>", "<ctrl+d>", "<down><down><down>"]],
] as const)("Enter on the line of %s goes on with what was begun there", async (_, way) => {
  const test = start();
  await play(test, [...way, "i", BEGUN, "<escape>", "<up><down>", "<enter>"]);
  expect(test.screen.text()).toContain(`❯ ${BEGUN}`);
});

it("what is typed or pasted on the message of a commit is its message", async () => {
  const test = start();
  await play(test, [GOLDEN, COMMIT, "fix: the clock"]);
  expect(test.screen.text()).toContain("❯ fix: the clock");
  await play(test, ["<enter>", "<home><down>"]);
  await test.send({ type: "paste", text: " and the bell" });
  expect(test.screen.text()).toContain("❯ fix: the clock and the bell");
  await play(test, ["<enter>", "<home>"]);
  await test.send({ type: "paste", text: "nowhere" });
  expect(test.screen.text()).toContain("Nothing was pasted");
});
