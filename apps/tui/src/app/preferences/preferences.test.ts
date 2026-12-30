/** The settings page and each setting from Ctrl+K. */
import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp } from "../testing.ts";

const OPEN = "<ctrl+k>settings<enter>";

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const)("the page at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows], settings: { bell: true } });
  await test.play(OPEN, "f", "alerts", "<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/filter-${columns}x${rows}.txt`);
  await test.play("<escape>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(
    `screens/settings-${columns}x${rows}.txt`,
  );
});

it("changes a value with Enter and brings the default back with x", async () => {
  const test = createTestApp();
  await test.play(OPEN, "f", "bell", "<enter>", "<enter>");
  expect(test.settings().bell).toBe(true);
  expect(test.screen.text()).toContain("Bell: on");
  await test.play("x");
  expect(test.settings().bell).toBe(false);
  await test.play("<ctrl+z>");
  expect(test.settings().bell).toBe(true);
  await test.play("<ctrl+z>");
  expect(test.settings().bell).toBe(false);
  await test.play("<escape>f", "width", "<enter><enter>", "12<enter>");
  expect(test.screen.text()).toContain("Write a whole number from 20 on.");
  await test.play("<ctrl+u>", "48<enter>");
  expect(test.settings().listWidth).toBe(48);
});

it("finds a setting by its name in Ctrl+K", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>", "light or dark<enter>");
  expect(test.settings().colours).toBe("terminal");
  await test.play("<enter>", "3");
  expect(test.settings().colours).toBe("light");
});

it("changes what a machine keeps, and what a project of it uses instead", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "o", "homelab-dev", "<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot("screens/machine-120x40.txt");
  await test.play("f", "permissions", "<enter><enter>", "1");
  expect(test.screen.text()).toContain("Permissions: Supervised");
  await test.play("x");
  expect(test.screen.text()).toContain("may do more without asking");
  await test.play("y");
  expect(test.screen.text()).toContain("Permissions: Full access");
  await test.play("<escape>f", "inactive", "<enter><enter>", "<ctrl+u>0<enter>");
  expect(test.screen.text()).toContain("Write a whole number from 1 to");
  await test.play("<escape>o", "scoreboard", "<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot("screens/project-120x40.txt");
});

it("says what is lost before something is deleted for a whole machine, and Ctrl+Z goes back", async () => {
  // The fake has it locked by an owner.
  const client = createFakeClient();
  const { settings } = client;
  client.settings = (...where) => {
    const all = settings(...where);
    return {
      ...all,
      get: () => ({
        ...all.get(),
        settings: all.get().settings.map((each) => ({ ...each, locked: null })),
      }),
    };
  };
  const test = createTestApp({ size: [120, 40], client });
  await test.play("<ctrl+k>", "guest links<enter>");
  expect(test.screen.text()).toMatch(/Guest links +off/u);
  await test.play("<enter>");
  expect(test.screen.text()).toContain("“Guest links” for homelab-dev?");
  await test.play("n");
  expect(test.screen.text()).toMatch(/Guest links +off/u);
  await test.play("<enter>", "y");
  expect(test.screen.text()).toContain("Guest links: on. ^Z undoes");
  await test.play("<ctrl+z>");
  expect(test.screen.text()).toMatch(/Guest links +off/u);
  await test.play("<ctrl+k>", "delete old tool calls<enter>", "<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot("screens/risk-120x40.txt");
  await test.play("<escape>");
  expect(test.screen.text()).toMatch(/Delete old tool calls +off/u);
});
