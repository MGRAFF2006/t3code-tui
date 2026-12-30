/** The review in the order of its guide, with guides that do not fit the changes. */
import { describe, expect, it } from "vite-plus/test";
import type { Guide } from "../../client/areas/guide/types.ts";
import { createTestApp, type TestApp } from "../testing.ts";
import { byGuide } from "./guide-rows.ts";
import { soon } from "../testing-soon.ts";

const PULLS = "<ctrl+k>pull requests<enter>";
const SIZES = [
  [60, 15],
  [80, 24],
  [120, 40],
] as const;
const open = async (size: readonly [number, number], ...steps: ReadonlyArray<string>) => {
  const test = createTestApp({ size });
  await test.play(PULLS, ...steps);
  await test.pass(0);
  return test;
};
const guideOf = (test: TestApp, number: number) => {
  const { environmentId, id: projectId } = test.client.overview
    .get()
    .projects.find(({ title }) => title === "scoreboard")!;
  const ref = { host: "github.com", repository: "judo-club/scoreboard" };
  return test.client.reviewGuide({ ...ref, environmentId, projectId, number });
};

describe("a review by its guide", () => {
  it.each(SIZES)("at %ix%i", async (columns, rows) => {
    const test = await open([columns, rows], "<enter>", "<ctrl+k>review guide<enter>");
    await test.play("n");
    await expect(test.screen.snapshot()).toMatchFileSnapshot(
      `./screens/guide-${columns}x${rows}.txt`,
    );
  });

  it("opens by file, and in the order somebody chose the next time", async () => {
    const test = await open([80, 24], "<enter>", "<ctrl+d>");
    expect(test.screen.text()).not.toContain("1 of 3");
    await test.play("o");
    expect(test.screen.text()).toContain("1 of 3  Why the clock drifted");
    await test.play("<escape>", "<ctrl+d>");
    await test.pass(0);
    expect(test.screen.text()).toContain("1 of 3  Why the clock drifted");
    await test.play("o");
    expect(test.screen.text()).not.toContain("1 of 3");
  });

  it("goes to the lines of an excerpt, and says when they are gone", async () => {
    const test = await open([80, 24], "<enter>", "<ctrl+k>review guide<enter>");
    await test.play("n", "<down><enter>");
    await test.pass(0);
    expect(test.screen.text()).toContain("timer.deadline = now + timer.left");
    expect(test.screen.text()).toContain("2A  Which clock is this?");
    await test.play("gn", "<down><down><down><enter>");
    await test.pass(0);
    expect(test.screen.text()).toContain("These lines are not in the changes.");
  });

  it("asks an agent exactly what the guide asks", async () => {
    const test = await open([80, 24], "<enter>", "<ctrl+k>review guide<enter>");
    await test.play("<down><enter>");
    expect(test.screen.text()).toContain("Which bouts of last season were long enough to notice?");
  });

  it("names the model and the plan before one is written, and says when it is there", async () => {
    const test = await open([80, 24], "<down><enter>", "<ctrl+d>", "m<wait>write a review<enter>");
    expect(test.screen.text()).toContain("Claude Opus 5.5");
    expect(test.screen.text()).toContain("your plan");
    await test.play("y");
    await test.pass(5_000);
    await soon(() => expect(guideOf(test, 43).get().guide).not.toBeNull());
    await test.pass(0);
    expect(test.screen.text()).toContain("The review guide is ready. o shows it.");
  });
});

describe("a guide that could not be written", () => {
  it("says so when it happens, and Enter on its row gives the whole reason", async () => {
    const test = await open([80, 24], "f", "build", "<enter>", "<enter>");
    await test.play("m<wait>write a review<enter>", "y");
    await test.pass(5_000);
    await soon(() => expect(guideOf(test, 38).get().writingSince).toBeNull());
    await test.pass(0);
    expect(test.screen.text()).toContain("The review guide was not written.");
    await test.play("/No review guide", "<escape>", "<enter>");
    expect(test.screen.text().replace(/\s+/gu, " ")).toContain(
      "The last try gave none: The model answered without a guide.",
    );
  });
});

describe("a guide that does not fit", () => {
  const stop = (index: number): Guide["stops"][number] => ({
    title: `Stop ${index}`,
    summary: "",
    attention: null,
    excerpts: [],
    files: [{ path: "a.ts", note: null }],
    notes: [],
    questions: [],
  });
  const tour = (stops: Guide["stops"]) =>
    byGuide({
      guide: { headSha: "9c0d1e2f3a4b", at: 0, modelLabel: "A model", stale: false, stops },
      older: "",
      files: ["a.ts", "b.ts"].map((path) => ({ id: path, path })),
      rows: ["a.ts", "b.ts"].map((file) => ({
        file,
        item: null,
        comment: null,
        line: { spans: [{ text: file }] },
      })),
      itemsOf: () => [],
      width: 60,
    });

  it("shows every file once, with thirty stops that name the same one or with none", () => {
    const many = tour(Array.from({ length: 30 }, (_, index) => stop(index)));
    expect(many.order).toEqual(["a.ts", "b.ts"]);
    expect(many.stopOf).toEqual(new Map([["a.ts", 0]]));
    expect([...many.spots.values()].filter(({ kind }) => kind === "elsewhere")).toHaveLength(29);
    expect(tour([]).order).toEqual(["a.ts", "b.ts"]);
  });
});
