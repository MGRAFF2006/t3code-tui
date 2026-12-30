/** What stands beside the conversation, and which of the two has the keys. */
import { expect, it } from "vite-plus/test";
import { createScene, entry } from "../conversation/scene.ts";
import type { Settings } from "../settings.ts";
import { createTestApp } from "../testing.ts";

const WIDE = [200, 40] as const;

/** A thread whose turn ends with changes when `end` is called. */
const working = async (settings: Partial<Settings>, size: readonly [number, number] = WIDE) => {
  const said = [
    entry("message", "20:50", { from: "you", text: "Repair the clock" }),
    entry("message", "20:51", { text: "The clock runs again." }),
  ];
  const scene = createScene(said, { thread: { running: true } });
  const test = createTestApp({ client: scene.client, size, settings });
  await test.play(scene.keys);
  return {
    test,
    end: async () => {
      const changes = entry("changes", "20:52", { files: 1, additions: 2, deletions: 1 });
      scene.change({ running: false }, [...said, changes]);
      await test.pass(500);
    },
    hasDiff: () => test.screen.text().includes("Turn changes"),
  };
};

it("opens what a turn changed beside the conversation, which keeps the keys", async () => {
  const { test, end, hasDiff } = await working({ turnChanges: "beside" });
  expect(hasDiff()).toBe(false);
  await end();
  expect(hasDiff()).toBe(true);
  await test.play("Thanks");
  expect(test.screen.text()).toContain("❯ Thanks");
  // ^D goes there, and Esc closes it and leads back.
  await test.play("<ctrl+d>");
  expect(test.app.page().key).toMatch(/^diff:/u);
  await test.play("<escape>");
  expect(hasDiff()).toBe(false);
  expect(test.app.page().key).toMatch(/^thread:/u);
  expect(test.screen.text()).toContain("❯ Thanks");
});

it("leaves the conversation together with what stands beside it", async () => {
  const { test, end, hasDiff } = await working({ turnChanges: "beside" });
  await end();
  await test.play("<escape><escape>");
  expect(test.app.page().places()).toContain("list");
  await test.play("/penalty<enter>");
  expect(test.screen.text()).toContain("Add keyboard control");
  expect(hasDiff()).toBe(false);
});

it.each([
  ["without the setting", {}, WIDE, ""],
  ["without the room", { turnChanges: "beside" }, [150, 40], ""],
  ["while somebody writes", { turnChanges: "beside" }, WIDE, "And now"],
  ["while a sheet is open", { turnChanges: "beside" }, WIDE, "<ctrl+k>"],
] as const)("does not open changes %s", async (_name, settings, size, keys) => {
  const { test, end, hasDiff } = await working(settings, size);
  if (keys !== "") await test.play(keys);
  await end();
  expect(hasDiff()).toBe(false);
});

it("hides what stands beside while the window is too narrow, and never takes the box for it", async () => {
  const { test, end, hasDiff } = await working({ turnChanges: "beside" });
  await end();
  test.screen.resize(120, 40);
  await test.pass(100);
  expect(hasDiff()).toBe(false);
  await test.play("Hello");
  expect(test.screen.text()).toContain("❯ Hello");
  test.screen.resize(200, 40);
  await test.pass(100);
  expect(hasDiff()).toBe(true);
});

it("opens a side chat beside its thread or in its place, and a click gives the keys to either", async () => {
  const open = async (children: Settings["children"], columns: number) => {
    const test = createTestApp({ size: [columns, 40], settings: { children } });
    await test.play("<ctrl+k>golden<enter>");
    const parent = test.app.page();
    await test.play("<ctrl+k>side chat<enter>");
    await test.pass(500);
    expect(test.app.page()).not.toBe(parent);
    return { test, parent, isBoth: test.screen.text().split("\n")[0]!.split("│").length === 3 };
  };
  expect((await open("place", 200)).isBoth).toBe(false);
  expect((await open("beside", 150)).isBoth).toBe(false);
  const { test, parent, isBoth } = await open("beside", 200);
  expect(isBoth).toBe(true);
  const child = test.app.page();
  test.screen.click(60, 37);
  expect(test.app.page()).toBe(parent);
  test.screen.click(150, 37);
  expect(test.app.page()).toBe(child);
  await test.play("<escape><escape>");
  expect(test.app.page()).toBe(parent);
});
