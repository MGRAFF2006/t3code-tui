import { expect, it } from "vite-plus/test";
import { createTestApp, type TestApp } from "../testing.ts";
import { soon } from "../testing-soon.ts";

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

it("steers a tab: address, back, zoom, size, light or dark", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "<down>");
  const tab = () => tabsOf(test)[1]!;
  await test.play("e", "<ctrl+u>3000<enter>");
  expect(tab()).toMatchObject({ url: "http://localhost:3000", canGoBack: true });
  await test.play("m", "back<enter>");
  expect(tab()).toMatchObject({ canGoBack: false, canGoForward: true });
  await test.play("m", "zoom<enter>", "150<enter>");
  await test.play("m", "size of<enter>", "se turned<enter>");
  await test.play("m", "light or dark<enter>", "3");
  expect(tab()).toMatchObject({ zoom: 1.5, size: "iPhone SE, 667 × 375", appearance: "dark" });
  expect(test.screen.text()).toContain("iPhone SE, 667 × 375, 150 %, dark");
  await test.play("<ctrl+z><ctrl+z>");
  expect(tab()).toMatchObject({ zoom: 1, appearance: "system" });
  await test.play("m", "viewport<enter>", "1280x100");
  expect(test.screen.text()).toContain("Write it like 1280x800");
});

it("asks before it takes a tab from an agent, and puts a picture into the message", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "m", "reload without<enter>");
  expect(test.screen.text()).toContain("while the agent uses this tab?");
  await test.play("n", "m", "take control<enter>", "y");
  expect(tabsOf(test)[0]?.held).toBe(true);
  expect(test.screen.text()).toContain("you have control");
  await test.play("m", "give control<enter>");
  expect(tabsOf(test)[0]?.held).toBe(false);
  await test.play("i");
  await soon(async () => {
    await test.pass(0);
    expect(test.screen.text()).toContain("The picture is in your next message.");
  });
  // Whoever types on means the agent.
  // The key led to another thread, so for a second nothing that is typed counts there.
  await test.pass(1_000);
  await test.play("look");
  expect(test.screen.text()).toMatch(/❯ \[Image 1: localhost.+\] look/u);
  const { ref } = test.app.overview().threads.find(({ title }) => title.startsWith("Golden"))!;
  const handle = test.client.open(ref);
  expect(handle.draft.attachments.get().map(({ name }) => name)).toEqual(["localhost-5173.jpg"]);
  handle.close();
});

it("opens tabs with a profile of one's own, and removes it with what it holds", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "m", "another profile<enter>", "new<enter>", "Work<enter>", "3000<enter>");
  const profile = tabsOf(test).at(-1)!.profile;
  expect(profile).not.toBe("default");
  await test.play("m", "browser profiles<enter>", "work<enter>", "1");
  await test.play("G<enter>");
  expect(test.screen.text()).toContain("New tab with the profile Work");
  await test.play("<escape>", "m", "browser profiles<enter>", "work<enter>", "3");
  expect(tabsOf(test).some((tab) => tab.profile === profile)).toBe(false);
  await test.play("m", "browser profiles<enter>");
  expect(test.screen.text()).not.toMatch(/Work(?!ing)/u);
});
