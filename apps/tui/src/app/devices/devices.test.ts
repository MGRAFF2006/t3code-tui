import { expect, it } from "vite-plus/test";
import { createTestApp, type TestApp } from "../testing.ts";

const OPEN = "<ctrl+k>devices<enter>";
const devicesOf = (test: TestApp) => {
  const host = test.app.overview().hosts.find(({ phase }) => phase === "connected")!;
  return test.client.devices(host.environmentId).get().devices;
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
    `screens/devices-${columns}x${rows}.txt`,
  );
});

it("takes a device from its thread and back, and powers it off after a yes", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "m", "take it<enter>");
  expect(devicesOf(test)[0]?.openIn).toBeNull();
  await test.play("<ctrl+z>");
  expect(devicesOf(test)[0]?.openIn).not.toBeNull();
  await test.play("x", "n");
  expect(devicesOf(test)[0]?.state).toBe("on");
  await test.play("x", "y");
  expect(devicesOf(test)[0]?.state).toBe("off");
});

it("asks which thread gets a device that none has", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "jj", "<enter>");
  expect(test.screen.text()).toContain("Which thread gets Pixel Fold?");
});
