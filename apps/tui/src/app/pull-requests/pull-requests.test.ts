/** Pull requests and issues, as a person uses them. */
import { describe, expect, it, vi } from "vite-plus/test";
import { createFakeClient, type FakeClient } from "../../client/fake.ts";
import { createTestApp, type TestApp } from "../testing.ts";

const PULLS = "<ctrl+k>pull requests<enter>";
const ISSUES = "<ctrl+k>issues<enter>";
const SIZES = [
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const;
const stored = async (test: TestApp, name: string) => {
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`./screens/${name}.txt`);
};
const open = async (size: readonly [number, number], ...steps: ReadonlyArray<string>) => {
  const test = createTestApp({ size });
  await test.play(...steps);
  await test.pass(0);
  return test;
};

describe("screens", () => {
  it.each(SIZES)("the list at %ix%i", async (columns, rows) => {
    await stored(await open([columns, rows], PULLS, "<down>"), `pulls-${columns}x${rows}`);
  });
  it.each(SIZES)("a pull request at %ix%i", async (columns, rows) => {
    const test = await open([columns, rows], PULLS, "<enter>");
    await stored(test, `pull-${columns}x${rows}`);
  });
  it.each(SIZES)("a review at %ix%i", async (columns, rows) => {
    const test = await open([columns, rows], PULLS, "<down><enter>", "<ctrl+d>");
    await test.play("<down><down><down>i", "Bitte 日本語 prüfen.", "<enter>");
    await stored(test, `review-${columns}x${rows}`);
  });
  it("the issues, and one of them", async () => {
    const test = await open([80, 24], ISSUES);
    await stored(test, "issues-80x24");
    await test.play("<enter>");
    await stored(test, "issue-80x24");
  });
});

/** The words of the hint line. */
const said = (test: TestApp) => test.screen.row(test.screen.terminal.rows - 1);
const first = "<enter>";
const REF = { host: "github.com", repository: "judo-club/scoreboard" };
const details = (test: TestApp, number: number) => {
  const { environmentId, id: projectId } = test.client.overview
    .get()
    .projects.find(({ title }) => title === "scoreboard")!;
  return test.client.pullRequest({ ...REF, environmentId, projectId, number }).get().details!;
};

describe("the list", () => {
  it("asks the forge for a filter and gives everything back with Esc", async () => {
    const test = await open([80, 24], PULLS);
    await test.play("f", "names");
    await test.pass(400);
    expect(test.screen.text()).toContain("feat(display)");
    expect(test.screen.text()).not.toContain("fix(timer)");
    await test.play("<escape>");
    await test.pass(0);
    expect(test.screen.text()).toContain("fix(timer)");
  });

  it("shows other views, saves one, and still has it the next time", async () => {
    const test = await open([80, 24], PULLS);
    await test.play("o<wait>merged<enter>");
    await test.pass(0);
    expect(test.screen.text()).toContain("Wettkampfregeln");
    await test.play("o<wait>save what<enter>", "Done ones<enter>");
    await test.play("o<wait>open<enter>");
    await test.pass(0);
    expect(test.screen.text()).not.toContain("Wettkampfregeln");
    await test.play("<escape>", PULLS, "o<wait>done ones<enter>");
    await test.pass(0);
    expect(test.screen.text()).toContain("Wettkampfregeln");
    expect(test.screen.row(0)).toContain("merged, all projects");
  });

  it("merges a marked row after reading it, and says what stands in the way", async () => {
    const test = await open([80, 24], PULLS);
    // This forge knows no stacks, so nothing is asked about them.
    test.client.fake.failNext("pulls.stack", "Nobody asked for this.");
    await test.play("m<wait>merge<enter>");
    expect(test.screen.text()).toContain("Merge #41 into main?");
    expect(test.screen.text()).toContain("Changes were requested.");
    // Enter answers nothing here.
    await test.play("<enter>");
    expect(details(test, 41).state).toBe("open");
    await test.play("1");
    expect(details(test, 41).state).toBe("merged");
    expect(said(test)).toContain("Merged into main.");
  });
});

describe("a pull request", () => {
  it("posts no sentence whose first letter opened the line, until somebody pauses or says so again", async () => {
    const test = await open([80, 40], PULLS, first);
    const before = details(test, 41).discussion.length;
    await test.play("i think so", "<enter>");
    expect(test.screen.text()).toContain("Enter again posts this.");
    expect(details(test, 41).discussion).toHaveLength(before);
    await test.play("<enter>");
    expect(details(test, 41).discussion.at(-1)).toMatchObject({ text: "think so" });
    await test.play("i", "Looks good");
    await test.pass(1_000);
    await test.play(".<enter>");
    expect(details(test, 41).discussion.at(-1)).toMatchObject({ text: "Looks good." });
  });

  it("takes a comment, keeps one that was left, and answers a discussion", async () => {
    const test = await open([80, 40], PULLS, first);
    await test.play("<tab>", "Is that all", "<escape>");
    expect(test.screen.text()).toContain("Tab to go on with what you began");
    await test.play("<escape>", first, "<tab>", "?", "<enter>");
    expect(details(test, 41).discussion.at(-1)).toMatchObject({ text: "Is that all?" });
    await test.play("GppGp");
    await test.play("<tab>");
    expect(test.screen.text()).toContain("Reply to kanako");
    await test.play("deadline, then<enter>");
    const thread = details(test, 41).discussion.find(({ kind }) => kind === "thread");
    expect(thread).toMatchObject({ remarks: [{}, { text: "deadline, then" }] });
  });

  it("finds text and goes on to the next place", async () => {
    const test = await open([80, 24], PULLS, first);
    await test.play("<ctrl+f>", "kanako");
    expect(test.screen.text()).toContain("Find  1 of 3");
    await test.play("<enter>");
    expect(test.screen.text()).toContain("Find  2 of 3");
    expect(test.screen.text()).toContain("Does this also hold");
    await test.play("<escape>");
    expect(test.screen.cursor).toBeNull();
  });

  it("closes with a way back", async () => {
    const test = await open([80, 24], PULLS, first);
    await test.play("m<wait>close<enter>");
    expect(details(test, 41).state).toBe("closed");
    await test.play("<ctrl+z>");
    expect(details(test, 41).state).toBe("open");
  });

  it("turns labels on and off without leaving the sheet", async () => {
    const test = await open([80, 24], PULLS, first);
    await test.play("m<wait>labels<enter>", "docs<enter>");
    expect(details(test, 41).labels).toEqual(["bug", "timer", "docs"]);
    await test.play("<enter>");
    expect(details(test, 41).labels).toEqual(["bug", "timer"]);
  });

  it("starts a thread on its branch and links it", async () => {
    const test = await open([80, 24], PULLS, "<down>", first);
    await test.play("m<wait>work<enter>");
    await test.pass(0);
    const { threads } = test.client.overview.get();
    const row = threads.find(({ worktree }) => worktree?.endsWith("pr-43"));
    expect(row).toBeDefined();
    const handle = test.client.open(row!.ref);
    expect(handle.get().pullRequests).toMatchObject([{ ref: { number: 43 } }]);
    handle.close();
  });
});

describe("a review", () => {
  it("keeps comments until it is submitted with a summary", async () => {
    const test = await open([80, 40], PULLS, "<down>", first, "<ctrl+d>");
    await test.play("<down><down><down>i", "Why?", "<enter>");
    expect(test.screen.text()).toContain("You, not submitted yet");
    await test.play("<escape>");
    expect(test.screen.text()).toContain("1 comment not submitted");
    await test.play("m<wait>submit<enter><tab>", "Nearly.", "<enter>");
    await test.pass(0);
    expect(test.screen.text()).toContain("1 comment goes with it. Summary: Nearly.");
    await test.play("3");
    const { discussion, review } = details(test, 43);
    expect(review).toBe("changes-requested");
    expect(discussion.at(-2)).toMatchObject({ kind: "review", text: "Nearly." });
    expect(discussion.at(-1)).toMatchObject({ path: "src/timer/timer.ts", side: "left", line: 13 });
    expect(test.screen.text()).not.toContain("not submitted");
  });

  it("comes first in the menu while comments wait, and takes words typed while reading", async () => {
    const test = await open([80, 24], PULLS, "<down><enter>");
    await test.play("m");
    expect(test.screen.text()).not.toMatch(/▎ +Submit review/u);
    await test.play("<escape>");
    await test.pass(1_000);
    await test.play("please", "<tab>");
    expect(test.screen.text()).toContain("❯ please");
    await test.play("<escape>", "<ctrl+d>", "<down><down><down>i", "Why?", "<enter>");
    await test.play("m");
    expect(test.screen.text()).toMatch(/▎ +Submit review/u);
    await test.play("<escape>", "<down>");
    await test.pass(1_000);
    await test.play("wrong here", "<tab>");
    expect(test.screen.text()).toContain("❯ wrong here");
  });

  it("changes, removes and brings back a comment", async () => {
    const test = await open([80, 40], PULLS, "<down>", first, "<ctrl+d>");
    await test.play("<down><down><down>i", "Why?", "<enter><down>");
    await test.play("e", " Really.", "<enter>");
    expect(test.screen.text()).toContain("Why? Really.");
    await test.play("<up><down>x");
    expect(test.screen.text()).not.toContain("Why? Really.");
    await test.play("<ctrl+z>");
    expect(test.screen.text()).toContain("Why? Really.");
  });

  it("ticks a file as viewed, folds it and goes on", async () => {
    const test = await open([80, 40], PULLS, "<down>", first, "<ctrl+d>", "v");
    expect(test.screen.text()).toContain("File 2 of 4   1 viewed");
    await test.play("<escape><ctrl+d>");
    await test.pass(0);
    expect(test.screen.text()).toMatch(/▸ src\/timer\/timer.ts +viewed/u);
  });
});

describe("issues", () => {
  it("starts work in a worktree and links it", async () => {
    const test = await open([80, 24], ISSUES, "m<wait>start<enter>", "1");
    await test.pass(0);
    const linked = test.client.overview.get().threads.filter(({ ref }) => {
      const handle = test.client.open(ref);
      const { issues } = handle.get();
      handle.close();
      return issues.some(({ number }) => number === "#12");
    });
    expect(linked.length).toBeGreaterThan(0);
  });

  it("creates one from a template and opens it", async () => {
    const test = await open([80, 24], "<ctrl+k>new issue<enter>");
    await test.play("<down><enter>", "fehler<enter>", "<down><enter>", "Uhr steht", "<enter>");
    await test.play("<down><down><enter>");
    await test.pass(0);
    expect(test.screen.row(0)).toContain("Uhr steht");
    expect(said(test)).toContain("Created.");
  });
});

it("a thread links, watches and lets go of a pull request", async () => {
  const test = await open([80, 24], "<down><down><down><down><down><down><enter>");
  await test.play("<ctrl+k>link a pull<enter>", "41<enter>");
  expect(said(test)).toContain("Linked.");
  await test.play("<ctrl+k>watch pull<enter>");
  expect(said(test)).toContain("Watched.");
  await test.play("<ctrl+k>open pull request<enter>");
  expect(test.screen.row(0)).toContain("#41 fix(timer)");
  await test.play("<escape>");
  expect(test.screen.row(0)).toContain("Golden score");
  await test.play("<ctrl+k>unlink pull<enter>");
  expect(said(test)).toContain("Unlinked.");
});

describe("workflow runs", () => {
  it("stand on the page they are about, and open", async () => {
    const test = await open([80, 24], PULLS);
    const asked = vi.spyOn(test.client, "workflowRunsAbout");
    await test.play("<enter>");
    await test.pass(0);
    await test.play("<escape>", "<enter>");
    await test.pass(0);
    // Once for each time the page opens, also when its details are there already.
    expect(asked).toHaveBeenCalledTimes(2);
    await test.play("/Workflow", "<escape>");
    expect(test.screen.text()).toContain("Workflow  ");
    await test.play("<enter>");
    await test.pass(0);
    expect(test.app.page().key).toContain("run-ask");
  });
});

describe("what goes with a pull request", () => {
  it("shows the stack, and names every layer that a merge takes along", async () => {
    const test = await open([80, 24], PULLS, "<down><enter>");
    await test.play("/Stack", "<escape>");
    expect(test.screen.text()).toContain("Stack  #41  fix(timer)");
    expect(said(test)).toContain("Enter open");
    // The layer that is this pull request itself.
    await test.play("<down>");
    expect(said(test)).not.toContain("Enter");
    await test.play("<up>");
    test.client.fake.failNext("pulls.stack", "The forge did not say.");
    await test.play("m<wait>merge<enter>");
    await test.pass(0);
    expect(test.screen.text()).toContain("The forge did not say.");
    expect(test.screen.text()).not.toContain("Merge #43");
    await test.play("m<wait>merge<enter>");
    await test.pass(0);
    expect(test.screen.text()).toContain("these are merged together: #41, #43.");
    // Who merges the upper one merges what somebody asked to change below it.
    expect(test.screen.text()).toContain("#41  changes were requested");
    expect(test.screen.text()).toContain("#43  1 check is still running");
    await test.play("<escape>", "<enter>");
    await test.pass(0);
    expect(test.screen.row(0)).toContain("#41 fix(timer)");
  });

  it("reads an artifact here", async () => {
    const test = await open([80, 24], PULLS, "<enter>", "m<wait>artifacts<enter>");
    await test.pass(0);
    expect(test.screen.text()).toContain("Messung der Pausen");
    await test.play("<enter>");
    expect(test.screen.text()).toContain("Zwölf Pausen: vorher 4 s zu lang");
  });

  it("orders the list by age", async () => {
    const test = await open([80, 24], PULLS, "o<wait>oldest<enter>");
    await test.pass(0);
    expect(test.screen.row(0)).toContain("open, oldest first");
    const lines = test.screen.text();
    expect(lines.indexOf("chore: update")).toBeLessThan(lines.indexOf("fix(timer)"));
  });
});

describe("as whom it goes out", () => {
  it("stands in the question before a merge, and by a comment where there are several accounts", async () => {
    const test = await open([80, 24], PULLS, "<enter>");
    await test.play("<tab>");
    expect(test.screen.text()).toContain("Comment on #41  as judo-club");
    await test.play("<escape>", "m<wait>merge<enter>");
    expect(test.screen.text().replace(/\s+/gu, " ")).toContain("It goes out as judo-club.");
  });
});

describe("an answer that comes late", () => {
  /** Pull requests that say nothing of themselves until they are let go. */
  const slow = () => {
    const fake = createFakeClient();
    let isLet = false;
    const looks: Array<() => void> = [];
    const started: Array<Parameters<FakeClient["startThread"]>[0]> = [];
    const client: FakeClient = {
      ...fake,
      pullRequest: (ref) => {
        const pull = fake.pullRequest(ref);
        return {
          ...pull,
          get: () => (isLet ? pull.get() : { ...pull.get(), details: null, loading: true }),
          subscribe: (look) => {
            looks.push(look);
            return pull.subscribe(look);
          },
        };
      },
      startThread: (input) => {
        started.push(input);
        return fake.startThread(input);
      },
    };
    const test = createTestApp({ client, size: [120, 40] });
    const letGo = async () => {
      isLet = true;
      for (const look of looks) look();
      await test.pass(50);
    };
    return { ...test, letGo, started };
  };

  it("merges nothing in front of whoever went on", async () => {
    const test = slow();
    await test.play(PULLS, "<down>", "m<wait>merge<enter>", "<up>");
    await test.letGo();
    expect(test.app.isFree()).toBe(true);
    expect(test.screen.text()).toContain("you had gone on. m has it again.");
  });

  it("starts work on the one that was marked then, and opens no thread over another place", async () => {
    const test = slow();
    await test.play(PULLS, "<down>");
    const meant = /#(\d+)/u.exec(
      test.screen
        .text()
        .split("\n")
        .find((row) => row.includes("▎"))!,
    )![1];
    await test.play("m<wait>work on it<enter>", "<up>");
    await test.letGo();
    expect(test.started).toHaveLength(1);
    expect(test.started[0]!.text).toContain(`#${meant} `);
    const { workspace } = test.started[0]!;
    expect(workspace).toMatchObject({ branch: details(test, Number(meant)).branch });
    expect(test.app.page().places()).toContain("pulls");
  });
});
