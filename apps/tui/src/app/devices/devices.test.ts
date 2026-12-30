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

it("turns devices on, and lets a machine use those of another computer", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "m", "where devices<enter>");
  expect(test.screen.text()).toMatch(/They come from +This machine/u);
  await test.play("<down><down><down><down><down><down><enter>", "<enter><enter>");
  expect(test.screen.text()).toContain("Write a name or an address");
  await test.play("me@studio<enter>", "<down><down><down><down><enter>");
  expect(test.screen.text()).toContain("It answers and has iOS simulators.");
  await test.play("<down><enter>");
  expect(test.screen.text()).toContain("studio is added.");
  await test.play("m", "turn devices off<enter>", "y");
  expect(test.screen.text()).toContain("Devices are off");
});

it("changes what is set on a device, and ^Z takes it back", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "e", "dark<enter>");
  expect(test.screen.text()).toContain("Pixel 9 is dark. ^Z undoes");
  await test.play("<ctrl+z>", "e");
  expect(test.screen.text()).toMatch(/Light or dark +light/u);
  await test.play("thinks<enter>", "100, 3<enter>");
  expect(test.screen.text()).toContain("Write two numbers");
});

it("puts a picture of the screen into the message of its thread", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "i");
  await test.pass(0);
  expect(test.screen.text()).toContain("The picture is in your next message");
  // The key led to another thread, so for a second nothing that is typed counts there.
  await test.pass(1_000);
  await test.play("look");
  expect(test.screen.text()).toMatch(/\[Image 1: .+\] look/u);
  await test.play("<escape><escape>", OPEN, "j");
  expect(test.screen.text()).not.toMatch(/i picture/u);
});
