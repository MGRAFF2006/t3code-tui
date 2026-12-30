/** What each page looks like at each size. A change here is a change somebody will see, so read the difference. */
import { describe, expect, it } from "vite-plus/test";
import { createFakeClient } from "../client/fake.ts";
import { createSignal } from "../client/signal.ts";
import { connectAtStart, firstThread } from "./connect/start.ts";
import { createTestApp, type TestApp } from "./testing.ts";

const SIZES = [
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const;

const PAGES: Readonly<Record<string, ReadonlyArray<string>>> = {
  list: ["<down><down>"],
  "list-open": ["<down><down>", "<enter>", "<escape>", "<end>", "<enter>"],
  filter: ["fjudo"],
  approval: ["<down><down><enter>"],
  question: ["<down><down><down><enter>"],
  working: ["<down><down><down><down><enter>", "Zeig die Restzeit auch auf dem großen Display"],
  reading: ["<down><down><down><down><down><down><enter><escape>"],
  // Words of threads only: new commands would change the rest.
  palette: ["<down><down><enter><ctrl+k>", "score"],
  options: ["<down><down><down><down><down><down><enter><ctrl+o>", "<down>"],
  new: ["<ctrl+n>"],
  keys: ["<down><down><down><down><down><down><enter><escape>", "?"],
  snooze: ["z"],
  menu: ["m"],
  rename: ["r"],
};

const stored = async (test: TestApp, name: string) => {
  // Every new command would change how many there are.
  const screen = test.screen
    .snapshot()
    .replace(/[─━] \d+ of \d{3}/gu, (found) => found.replace(/\d/gu, "n"));
  await expect(screen).toMatchFileSnapshot(`./screens/${name}.txt`);
};

describe("pages", () => {
  const screens = Object.entries(PAGES).flatMap(([name, keys]) =>
    SIZES.map((size) => ({ name: `${name}-${size.join("x")}`, keys, size })),
  );
  it.each(screens)("$name", async ({ name, keys, size }) => {
    const test = createTestApp({ size });
    await test.play(...keys);
    // A request is dim until it could be read.
    if (/^(?:approval|question)-/u.test(name)) await test.pass(300);
    await stored(test, name);
  });
});

describe("states of the connection", () => {
  it("says what helps when no machine is there", async () => {
    const client = createFakeClient();
    for (const { environmentId } of client.overview.get().hosts) await client.forget(environmentId);
    client.fake.failNext(
      "connectLocal",
      "T3 Code does not run on this machine. Start it and look again.",
    );
    const test = createTestApp({ client });
    await connectAtStart(test.app, null);
    await test.pass(0);
    await stored(test, "connect-80x24");
  });

  it("opens the box for the first thread when there is none yet", async () => {
    const client = createFakeClient();
    const overview = createSignal({ ...client.overview.get(), threads: [] });
    const older = createSignal({ ...client.older.get(), count: 0 });
    const test = createTestApp({
      client: { ...client, overview, older },
      folder: "/home/mathis/Projects/scoreboard",
    });
    firstThread(test.app);
    await test.pass(0);
    await stored(test, "first-80x24");
  });

  it("keeps the thread readable while its machine is away", async () => {
    const test = createTestApp();
    await test.play("<down><down><down><down><down><down><enter>");
    test.client.fake.disconnect(test.client.overview.get().hosts[0]!.environmentId);
    await test.pass(0);
    await stored(test, "offline-80x24");
  });

  it("shows the saved list while it connects", async () => {
    const test = createTestApp({ client: createFakeClient({ cached: true }) });
    await stored(test, "cached-80x24");
  });
});

/** Where a diff, a file or a terminal goes: over the list, and beside the page before it when there is room. */
it.each(SIZES.slice(1))("a wide page at %ix%i", async (columns, rows) => {
  const test = createTestApp({ size: [columns, rows] });
  await test.play("<down><down><down><down><down><down><enter><escape>");
  test.app.push({
    key: "wide",
    place: "wide",
    title: () => ({ text: "Turn changes", where: "2 files" }),
    places: () => ["read"],
    hints: () => ["page.back"],
    status: () => ({ left: [{ text: "File 1 of 2", style: { ink: "quiet" } }], right: [] }),
    foot: () => [{ text: "i to comment on this line", style: { ink: "quiet" } }],
    body: (surface) => {
      surface.text(3, 0, "src/clock/useMatchClock.ts");
      return { above: 0, below: 0 };
    },
  });
  await test.pass(0);
  await stored(test, `wide-page-${columns}x${rows}`);
  await test.play("<escape>");
  expect(test.app.page().places()).toContain("conversation:read");
});

it("asks for more room", async () => {
  const test = createTestApp({ size: [36, 8] });
  await stored(test, "small-36x8");
});
