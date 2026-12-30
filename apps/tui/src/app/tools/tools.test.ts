/** The servers and skills of agents, and what runs without asking. */
import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createTestApp } from "../testing.ts";

const OPEN = "<ctrl+k>tools<enter>";

it.each([
  [60, 15],
  [80, 24],
  [120, 40],
] as const)("the pages at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  const shot = (name: string) =>
    expect(test.screen.snapshot()).toMatchFileSnapshot(`screens/${name}-${columns}x${rows}.txt`);
  await test.play(OPEN, "j");
  await shot("machine");
  await test.play("j", "<enter>");
  await shot("form");
  await test.play("<escape>", "o", "scoreboard", "<enter>", "<home>jjj", "v");
  await shot("project");
  await test.play("<escape>", "<ctrl+k>without asking<enter>", "j");
  await shot("approvals");
});

it("signs in on a page of its own and takes the address the browser ends at", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "j", "<enter>");
  await test.pass(50);
  expect(test.screen.text()).toContain("https://linear.example/oauth/authorize");
  await test.play("<enter>", "nonsense<enter>");
  expect(test.screen.text()).toContain("Paste the whole address");
  await test.play("<enter>", "http://localhost:1/?code=made-up<enter>");
  await test.pass(50);
  expect(test.screen.text()).toContain("Signed in to linear on homelab-dev.");
  expect(test.screen.text()).not.toContain("made-up");
});

it("adds a server, and forgets a secret that was not kept", async () => {
  const client = createFakeClient();
  const test = createTestApp({ client, size: [120, 40] });
  await test.play(OPEN, "jjj", "<enter>", "<enter>", "club<enter>");
  await test.play("<down><down><enter>", "node 'my tools/club.js'<enter>");
  await test.play("<down><enter>", "CLUB_TOKEN<enter>", "1", "made-up<enter>");
  expect(test.screen.text()).toMatch(/CLUB_TOKEN +••••/u);
  await test.play("<escape>");
  await test.play("<enter>");
  expect(test.screen.text()).toContain("node 'my tools/club.js'");
  expect(test.screen.text()).toMatch(/CLUB_TOKEN +not typed yet/u);
});

it("a project turns a server of its machine off for itself and follows it again", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play(OPEN, "o", "scoreboard", "<enter>", "<home>jj", "v");
  expect(test.screen.text()).toContain("Off, only here");
  await test.play("x");
  expect(test.screen.text()).toContain("docs is as homelab-dev has it.");
  expect(test.screen.text()).not.toContain("Off, only here");
});

it("takes back at once what was allowed for good", async () => {
  const test = createTestApp({ size: [120, 40] });
  await test.play("<ctrl+k>always allow<enter>", "<end>", "x");
  expect(test.screen.text()).toContain("Codex asks again the next time.");
  expect(test.screen.text()).toContain("1 always allowed");
});

it("says in its title that the machine is away as soon as it is, and no longer once it is back", async () => {
  const test = createTestApp({ size: [60, 15] });
  await test.play("<ctrl+k>tools<enter>");
  const { environmentId } = test.client.overview.get().hosts[0]!;
  expect(test.screen.row(0)).toMatch(/Tools +homelab-dev +/u);
  test.client.fake.disconnect(environmentId);
  await test.pass(0);
  expect(test.screen.row(0)).toMatch(/Tools +homelab-dev, away/u);
  test.client.fake.reconnect(environmentId);
  await test.pass(0);
  expect(test.screen.row(0)).not.toContain("away");
});
