import { expect, it } from "vite-plus/test";
import { createTestApp, type TestApp } from "../testing.ts";

const OPEN = "<ctrl+k>golden<enter><ctrl+k>browser<enter>";
const tabsOf = (test: TestApp) => {
  const ref = test.app.overview().threads.find(({ title }) => title.startsWith("Golden"))!.ref;
  return test.client.previews(ref).get().tabs;
};

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const)("the page at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  await test.play(OPEN);
  await expect(test.screen.snapshot()).toMatchFileSnapshot(
    `screens/browser-${columns}x${rows}.txt`,
  );
});

it("opens a tab from the number of a port, closes one and brings it back", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "G", "<enter>", "3000<enter>");
  expect(tabsOf(test).at(-1)?.url).toBe("http://localhost:3000");
  await test.play("g", "x");
  expect(tabsOf(test)).toHaveLength(2);
  await test.play("<ctrl+z>");
  expect(tabsOf(test).at(-1)?.url).toBe("http://localhost:5173/");
});

it("stops only a server that may be stopped, and only after a yes", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "jjj", "x");
  expect(test.screen.text()).toContain("T3 Code may not stop this one.");
  await test.play("k", "x", "n");
  expect(test.screen.text()).toContain("port 5173");
  await test.play("x", "y");
  expect(test.screen.text()).toContain("Port 5173 is free.");
});
