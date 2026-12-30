/** The settings page and each setting from Ctrl+K. */
import { expect, it } from "vite-plus/test";
import type { Setting, SettingValue } from "../../client/areas/settings/types.ts";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp } from "../testing.ts";
import { riskOf } from "./risks.ts";

const OPEN = "<ctrl+k>settings<enter>";

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const)("the page at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows], settings: { bell: true } });
  await test.play(OPEN, "f", "alerts", "<tab>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/filter-${columns}x${rows}.txt`);
  await test.play("<escape>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot(
    `screens/settings-${columns}x${rows}.txt`,
  );
});

it("changes a value with Enter and brings the default back with x", async () => {
  const test = createTestApp();
  await test.play(OPEN, "f", "bell", "<enter>");
  expect(test.settings().bell).toBe(true);
  expect(test.screen.text()).toContain("Bell: on");
  await test.play("x");
  expect(test.settings().bell).toBe(false);
  await test.play("<ctrl+z>");
  expect(test.settings().bell).toBe(true);
  await test.play("<ctrl+z>");
  expect(test.settings().bell).toBe(false);
  await test.play("<escape>f", "width of the thread", "<enter>", "12<enter>");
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
  // Enter rests for a moment when other rows came under the bar.
  await test.pass(500);
  await test.play("f", "permissions", "<enter>", "1");
  expect(test.screen.text()).toContain("Permissions: Supervised");
  await test.play("x");
  expect(test.screen.text()).toContain("may do more without asking");
  await test.play("y");
  expect(test.screen.text()).toContain("Permissions: Full access");
  await test.play("<escape>f", "inactive", "<enter>", "<ctrl+u>0<enter>");
  expect(test.screen.text()).toContain("Write a whole number from 1 to");
  await test.play("<escape>o", "scoreboard", "<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot("screens/project-120x40.txt");
});

it("tries the address telemetry goes to", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "o", "homelab-dev", "<enter>");
  await test.pass(500);
  await test.play("f", "traces endpoint", "<enter>");
  await test.play("localhost:4318<enter>");
  expect(test.screen.text()).toContain("starts with http://");
  await test.play("<ctrl+u>http://localhost:4318/v1/traces<enter>");
  await test.play("t");
  expect(test.screen.text()).toContain("It took them, in 12 ms.");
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
  await test.play("<ctrl+k>", "guest links: off<enter>");
  expect(test.screen.text()).toMatch(/Guest links +off/u);
  await test.play("<enter>");
  expect(test.screen.text()).toContain("“Guest links” for homelab-dev?");
  await test.play("n");
  expect(test.screen.text()).toMatch(/Guest links +off/u);
  await test.play("<enter>", "y");
  expect(test.screen.text()).toContain("Guest links: on. ^Z undoes");
  // A setting is changed from many places, so it is taken back from everywhere.
  await test.play("<escape>", "<ctrl+z>");
  expect(test.screen.text()).toContain("Took back “Guest links: on” in Settings.");
  await test.play("<ctrl+k>", "guest links: off<enter>");
  expect(test.screen.text()).toMatch(/Guest links +off/u);
  await test.play("<ctrl+k>", "delete old tool calls<enter>", "<enter>");
  await expect(test.screen.snapshot()).toMatchFileSnapshot("screens/risk-120x40.txt");
  await test.play("<escape>");
  expect(test.screen.text()).toMatch(/Delete old tool calls +off/u);
});

it("leads to the machine when only that has the setting somebody looks for", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "f", "workflows");
  expect(test.screen.text()).toContain("This is a setting of homelab-dev: Workflows.");
  await test.play("<enter>");
  expect(test.screen.text()).toContain("Settings   homelab-dev");
  expect(test.screen.text()).toMatch(/▎ +Workflows +off/u);
});

it("asks before every setting that deletes something or lets more happen, and never on the way back", () => {
  const asks = (id: string, now: SettingValue, next: SettingValue) =>
    riskOf({ id, value: now } as Setting, "homelab", next) !== null;
  for (const [id, careful, free] of [
    ["storageCleanup.worktreeOnDelete", false, true],
    ["storageCleanup.worktreeOnMerge", false, true],
    ["storageCleanup.worktreeUnchanged", false, true],
    ["storageCleanup.worktreeAfterDays", null, 30],
    ["storageCleanup.worktreeAfterDays", 30, 3],
    ["storageCleanup.worktreeSettledAfterDays", 1, 0],
    ["storageCleanup.browserArtifactsAfterDays", null, 30],
    ["storageCleanup.logsAfterDays", 14, 7],
    ["usageHistoryRetentionDays", null, 92],
    ["usageHistoryRetentionDays", 92, 30],
    ["storageCleanup.worktreeKeepWhen", "any-local-files", "uncommitted-changes"],
    ["deleteOldToolCalls", false, true],
    ["defaultRuntimeMode", "approval-required", "auto"],
    ["enableAgentBrowserAccess", false, true],
    ["enableAgentDeviceAccess", false, true],
    ["enablePreviewTunnel", false, true],
    ["guestSharingEnabled", false, true],
    ["workflowsEnabled", false, true],
    ["requireConnectDeviceApproval", true, false],
    ["telemetryTier", "minimal", "full"],
  ] as const) {
    expect(asks(id, careful, free), id).toBe(true);
    expect(asks(id, free, careful), id).toBe(false);
  }
});

it("leads from a thread that cannot be shared to the setting of its machine", async () => {
  const client = createFakeClient();
  client.fake.refuseSharing({ ok: false, missing: "setting", message: "Guest links are off." });
  const test = createTestApp({ size: [120, 40], client });
  await test.play("<ctrl+k>member<enter>", "<ctrl+k>share with guest<enter>", "1");
  expect(test.screen.text()).toContain("Settings   homelab-dev");
  expect(test.screen.text()).toMatch(/▎ +Guest links/u);
});

it("says why something of the desktop app is not a setting here, and lets the text take all the width", async () => {
  const test = createTestApp({ size: [200, 30] });
  await test.play(OPEN, "ffont<enter>");
  expect(test.screen.text()).toContain("A terminal program cannot choose them.");
  await test.play("<escape>", "fwidth of the text<enter>");
  expect(test.settings().textWidth).toBe("all");
});

it("says that broadcast mode knows patterns only when it is switched on", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play("<ctrl+k>broadcast<enter>", "<enter>");
  expect(test.settings().broadcast).toBe(true);
  expect(test.screen.text()).toContain("It knows patterns, not every secret");
});

it("shows every time on the clock of the person, also in what is on the screen already", async () => {
  const test = createTestApp({ size: [200, 40] });
  await test.play("<ctrl+k>member<enter>");
  expect(test.screen.text()).toMatch(/\b18:00\b/u);
  test.app.change({ clock: "12" });
  await test.pass(0);
  expect(test.screen.text()).toMatch(/\b6:00 PM\b/u);
  expect(test.screen.text()).not.toMatch(/\b18:00\b/u);
  test.app.change({ clock: "24" });
});

it("^Z does not reach past something newer that cannot be taken back", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "fclock<enter>");
  expect(test.settings().clock).toBe("12");
  await test.app.act(async () => ({ ok: true }), { say: "Taken back." });
  await test.play("<ctrl+z>");
  expect(test.settings().clock).toBe("12");
  await test.play("<enter><ctrl+z>");
  expect(test.settings().clock).toBe("12");
});
