import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp } from "../testing.ts";

const projects = (test: ReturnType<typeof createTestApp>) =>
  test.app
    .overview()
    .projects.filter((project) => !project.scratch)
    .map(({ title, archived }) => (archived ? `${title}, archived` : title));

it("keeps the prompt when a clone fails, and takes the project once it is there", async () => {
  const test = createTestApp();
  await test.play("<ctrl+n>Fix the draw");
  test.client.fake.failNext("clone", "The repository needs a sign-in.");
  await test.play("<ctrl+o>add project<enter>", "https://example.org/kata.git<enter>");
  expect(test.screen.text()).toContain("kata was not cloned. The repository needs a sign-in.");
  await test.play("<ctrl+r>");
  expect(test.screen.text()).toMatch(/Project +kata/u);
  expect(test.screen.text()).toContain("❯ Fix the draw");
});

it("goes into folders, makes new ones and never offers a project twice", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>projects<enter><end><enter>");
  expect(test.screen.text()).not.toMatch(/scoreboard +~/u);
  await test.play("~/Pro<enter>");
  expect(test.screen.text()).toMatch(/scoreboard +a project already/u);
  await test.play("neu<enter>");
  expect(projects(test)).toContain("neu");
});

it("archives instead of deleting threads, and takes that back", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>projects<enter><home>x");
  expect(test.screen.text()).toContain("Remove it and delete 3 threads");
  await test.play("a");
  expect(projects(test)).toContain("scoreboard, archived");
  await test.play("<ctrl+n><ctrl+o>scoreboard");
  expect(test.screen.text()).not.toMatch(/Project +scoreboard/u);
  await test.play("<escape><escape><ctrl+z>");
  expect(projects(test)).toContain("scoreboard");
});

it("keeps the filter with Tab, and says what can be done with the row", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>projects<enter>");
  expect(test.screen.row(23)).toContain("m actions");
  await test.play("fjudo<tab>");
  expect(test.screen.row(23)).toContain("m actions");
  expect(test.screen.text()).toMatch(/Filter judo .*1 of 3/u);
  await test.play("<escape>");
  expect(test.screen.text()).not.toContain("Filter");
});

it("looks at the worktrees again when their machine comes back", async () => {
  const client = createFakeClient();
  const project = client.overview.get().projects[0]!;
  const { worktrees } = client;
  client.worktrees = async () => ({ ok: false, message: "homelab-dev is not connected." });
  const test = createTestApp({ client });
  await test.play("<ctrl+k>projects<enter><home>m", "worktrees<enter>");
  expect(test.screen.text()).toContain("is not connected.");
  client.worktrees = worktrees;
  client.fake.disconnect(project.environmentId);
  await test.pass(0);
  client.fake.reconnect(project.environmentId);
  await test.pass(0);
  expect(test.screen.text()).not.toContain("homelab-dev is not connected.");
});

it("stays on the project that was found once the filter is gone", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play("<ctrl+k>projects<enter>", "f", "judo", "<escape>");
  expect(test.screen.text()).toMatch(/▎ +judo-club-site/u);
  expect(test.screen.text()).toContain("scoreboard ");
  // Other words begin at the first row again.
  await test.play("f", "homelab");
  expect(test.screen.text()).not.toMatch(/▎ +judo-club-site +\d/u);
});
