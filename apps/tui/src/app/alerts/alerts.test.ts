/** What reaches somebody who does not look at the terminal. */
import { expect, it, vi } from "vite-plus/test";
import { createTestApp, type TestApp } from "../testing.ts";

const AWAY = { type: "focus", focused: false } as const;
const HERE = { type: "focus", focused: true } as const;
/** Gives an idle thread something to do. */
const begin = (test: TestApp) =>
  test.play("<down><down><down><down><down><down><enter>", "Und jetzt?", "<enter>");
const finish = async (test: TestApp) => {
  for (let step = 0; step < 40; step += 1) test.client.fake.step();
  await test.pass(2_000);
};
const news = (test: TestApp) => test.screen.rung.filter((each) => !each.startsWith("progress"));

it("says once that a turn ended, only to somebody who is away, and a click leads there", async () => {
  const test = createTestApp({ settings: { bell: true, notifications: true } });
  await begin(test);
  await test.send(AWAY);
  await test.pass(5_000);
  expect(news(test)).toEqual([]);
  await finish(test);
  const [bell, first, ...more] = news(test);
  expect(bell).toBe("bell");
  expect(first).toMatch(/^Thread completed: /u);
  await test.pass(60_000);
  expect(news(test)).toHaveLength(2 + more.length);

  const row = test.app.overview().threads.find((each) => first!.includes(each.title))!;
  await test.send(HERE);
  await test.send({ type: "notification", id: row.key });
  expect(test.app.openKey()).toBe(row.key);
  expect(test.screen.rung.filter((each) => each.startsWith("progress"))).toEqual([
    "progress busy",
    "progress none",
  ]);
});

it.each([
  ["in front", {}, HERE],
  ["not wanted for finished turns", { alertDone: false }, AWAY],
  ["switched off", { bell: false, notifications: false }, AWAY],
] as const)("is quiet when it is %s", async (_name, settings, where) => {
  const test = createTestApp({ settings: { bell: true, notifications: true, ...settings } });
  await begin(test);
  await test.send(where);
  await finish(test);
  expect(news(test)).toEqual([]);
});

it("a terminal that never says whether it is in front counts as left after two minutes", async () => {
  const test = createTestApp({
    settings: { notifications: true },
    screen: { capabilities: { focusEvents: false } },
  });
  const watched = vi.spyOn(test.client, "watched");
  await begin(test);
  await test.pass(3 * 60_000);
  // Open threads change less often then.
  expect(watched).toHaveBeenLastCalledWith(false);
  await finish(test);
  expect(news(test)[0]).toMatch(/^Thread completed: /u);
  await test.play("<down>");
  expect(watched).toHaveBeenLastCalledWith(true);
});
