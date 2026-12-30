import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";
import { keepBegun } from "./kept.ts";

const started = (test: ReturnType<typeof createTestApp>) => {
  const ref = test.app.page().thread?.();
  if (!ref) throw new Error("No thread was opened.");
  return test.client.open(ref).get().settings;
};

it("brings back the text of a new thread with every choice, and starts with exactly those", async () => {
  const first = createTestApp();
  await first.play("<ctrl+n>", "<ctrl+o>sonnet<enter>", "<ctrl+o>supervised<enter>");
  await first.play("<ctrl+o>new worktree from fix<enter>", "<ctrl+o>mode plan<enter>", "Fix it");
  await first.play("<ctrl+q>");
  first.app.stop();

  const test = createTestApp({ file: first.file });
  await test.play("<ctrl+n>");
  const text = test.screen.text();
  expect(text).toContain("❯ Fix it");
  expect(text).toMatch(/Workspace +New worktree +from fix\/golden-score/u);
  expect(text).toMatch(/Model +Claude Sonnet/u);
  expect(text).toMatch(/Permissions +Supervised/u);
  expect(text).toMatch(/Mode +Plan/u);
  await test.play("<enter>");
  expect(started(test)).toMatchObject({
    model: { model: expect.stringContaining("sonnet") },
    runtimeMode: "approval-required",
    interactionMode: "plan",
  });
  // What was sent does not come back.
  await test.play("<escape><escape><ctrl+n>");
  expect(test.screen.text()).not.toContain("Fix it");
});

it("does not start with another model or a wider permission when what was chosen is gone", async () => {
  const test = createTestApp();
  const project = test.app.overview().projects[0]!;
  keepBegun(test.app, {
    environmentId: project.environmentId,
    projectId: project.id,
    text: "Fix it",
    model: { ...test.app.overview().threads[0]!.model, model: "claude-opus-4" },
    several: [],
    permissions: "auto",
    mode: "default",
    workspace: null,
  });
  await test.play("<ctrl+n>");
  expect(test.screen.text()).toMatch(/Model +claude-opus-4 +is not there any more/u);
  await test.play("<enter>");
  expect(test.app.page().key).toBe("new-thread");
  await test.play("<ctrl+o>opus<enter>");
  expect(test.screen.text()).toContain("Auto-accept edits");
  await test.play("<enter>");
  expect(started(test).runtimeMode).toBe("auto-accept-edits");
});

it("says what the project's permission is", async () => {
  const test = createTestApp();
  await test.play("<ctrl+n>");
  expect(test.screen.text()).toMatch(/Permissions +Full access +from the project/u);
});
