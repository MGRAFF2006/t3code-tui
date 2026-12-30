import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp } from "../testing.ts";

const OPEN = "<ctrl+k>earlier sessions<enter>";

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
] as const)("the page at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  await test.play(OPEN);
  await expect(test.screen.snapshot()).toMatchFileSnapshot(
    `screens/earlier-${columns}x${rows}.txt`,
  );
});

it("takes over several folders, and one that fails does not stop the next", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client, size: [120, 40] });
  await test.play(OPEN, "v", "j", "j", "v", "<enter>");
  expect(test.screen.text()).toContain("Take over 17 conversations?");
  expect(test.screen.text()).toContain("only deleting them");
  client.fake.failNext("earlier.take", "The folder cannot be read.");
  await test.play("y");
  await test.pass(50);
  expect(test.screen.text()).toContain("scoreboard: The folder cannot be read.");
  expect(test.screen.text()).toContain("3 folders with a project in T3 already");
});
