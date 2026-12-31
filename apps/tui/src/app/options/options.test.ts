import { describe, expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";

it("opens for the thread that is marked in the list, with its name", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+o>");
  await test.pass(100);
  expect(test.screen.text()).toContain("Options of “Größere Anzeige");
  await test.play("plan<enter>");
  await test.pass(100);
  expect(test.app.page().key).toBe("threads");
  await test.play("<enter>");
  await test.pass(100);
  expect(test.screen.text()).toMatch(/Supervised, Plan|Plan, |, Plan/u);
});

it("Tab takes a row and stays, with an empty line, and Enter takes the last one", async () => {
  const test = createTestApp({ size: [100, 30] });
  await test.play("<ctrl+n>", "<ctrl+o>", "sonnet<tab>");
  expect(test.app.isFree()).toBe(false);
  expect(test.screen.text()).toMatch(/❯ (?!sonnet)/u);
  expect(test.screen.text()).toMatch(/✓ .*Sonnet/u);
  await test.play("supervised<enter>");
  expect(test.app.isFree()).toBe(true);
  expect(test.screen.text()).toMatch(/Sonnet[^\n]*/u);
});

describe("the bar stands on what is chosen", () => {
  const bar = (test: ReturnType<typeof createTestApp>) =>
    test.screen.text().split("\n")[test.screen.find("▎")!.y]!;
  const projectOf = (test: ReturnType<typeof createTestApp>) => /✓ (\S+)/u.exec(bar(test))?.[1];

  it.each([
    [100, 30],
    [60, 20],
  ] as const)(
    "when it opens and after Tab, so Enter changes nothing (%i × %i)",
    async (...size) => {
      const test = createTestApp({ size });
      await test.play("<ctrl+n>", "<ctrl+o>");
      expect(bar(test)).toContain("✓");
      for (const project of ["judo-club-site", "scoreboard", "judo-club-site"]) {
        await test.play(`project ${project}<tab>`);
        expect(projectOf(test)).toBe(project);
        await test.play("<enter>", "<ctrl+o>");
        expect(projectOf(test)).toBe(project);
      }
    },
  );

  it("for every group, also when another choice takes rows away", async () => {
    const test = createTestApp({ size: [100, 40] });
    await test.play("<ctrl+n>", "<ctrl+o>");
    for (const words of ["sonnet", "low", "full access", "plan", "new worktree", "scoreboard"]) {
      await test.play(`${words}<tab>`);
      expect([words, bar(test)]).toEqual([words, expect.stringContaining("✓")]);
    }
  });
});
