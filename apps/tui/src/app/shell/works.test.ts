/** What a key began opens nothing in front of somebody who went on, and no page has to think of it. */
import { expect, it } from "vite-plus/test";
import type { App, Page } from "../types.ts";
import { mouse } from "../../ui/testing.ts";
import { createTestApp } from "../testing.ts";

const plainPage = (key: string, more: Partial<Page> = {}): Page => ({
  key,
  title: () => ({ text: key }),
  places: () => [key, "read"],
  hints: () => ["page.back"],
  status: () => ({ left: [], right: [] }),
  body: () => ({ above: 0, below: 0 }),
  ...more,
});
const question = (title: string, closed = () => {}) => ({
  kind: "choose" as const,
  title,
  answers: [{ key: "y", label: "Yes", run: () => {} }],
  closed,
});

/** A page whose Enter waits, and then does `then` without a thought. */
async function waits(then: (app: App) => void | Promise<void>) {
  const test = createTestApp();
  const lets: Array<() => void> = [];
  const wait = () => new Promise<void>((resolve) => lets.push(resolve));
  const asks = async () => {
    await wait();
    await then(test.app);
  };
  test.app.push(plainPage("Asking", { moves: { enter: () => void asks() } }));
  await test.play("<enter>");
  const answer = async () => {
    lets.shift()!();
    await test.pass(1);
  };
  return { ...test, answer, wait };
}

it("opens a question for whoever waited", async () => {
  const test = await waits((app) => app.open(question("Really?")));
  await test.answer();
  expect(test.screen.text()).toContain("Really?");
  expect(test.app.isFree()).toBe(false);
});

it("offers it behind ^R to whoever went on, and not in front of them", async () => {
  const test = await waits((app) => app.open(question("Really?")));
  await test.play("<escape>");
  await test.answer();
  expect(test.app.isFree()).toBe(true);
  expect(test.screen.text()).toContain("“Really?” came late.   ^R opens it");
  // A key that means yes there means nothing here.
  await test.play("y");
  expect(test.app.isFree()).toBe(true);
  await test.play("<ctrl+r>");
  expect(test.app.isFree()).toBe(false);
});

it("closes for good what nobody wanted to see", async () => {
  let closed = 0;
  const test = await waits((app) => app.open(question("Really?", () => (closed += 1))));
  await test.play("<escape>");
  await test.answer();
  expect(closed).toBe(0);
  await test.pass(5_000);
  expect(closed).toBe(1);
  await test.play("<ctrl+r>");
  expect(test.app.isFree()).toBe(true);
});

it.each([
  ["a page", (app: App) => app.push(plainPage("Late"))],
  ["a thread", (app: App) => app.openThread(app.overview().threads[0]!.ref)],
  ["the list", (app: App) => app.toList()],
] as const)("nor does %s come in front", async (_what, then) => {
  const test = await waits(then);
  await test.play("<ctrl+k>golden<enter>");
  const there = test.app.page();
  await test.answer();
  expect(test.app.page()).toBe(there);
});

it("leaves the question alone that somebody is reading", async () => {
  const test = await waits((app) => app.closeSheets());
  await test.play("<ctrl+k>");
  await test.answer();
  expect(test.app.isFree()).toBe(false);
});

it("may go on from what it opened itself, and from an answer to its own question", async () => {
  let more: (() => Promise<void>) | null = null;
  const test = await waits(async (app) => {
    app.push(plainPage("First"));
    await more!();
    await new Promise<void>((resolve) =>
      app.open({
        ...question("Go on?"),
        answers: [{ key: "y", label: "Yes", run: resolve }],
      }),
    );
    app.push(plainPage("Second"));
  });
  more = test.wait;
  await test.answer();
  expect(test.app.page().key).toBe("First");
  await test.answer();
  await test.play("y");
  expect(test.app.page().key).toBe("Second");
});

it("keeps to it through a pause that is awaited, and lets through what looked itself", async () => {
  const pause = (app: App) => new Promise<void>((resolve) => app.clock.later(1_000, resolve));
  const paused = await waits(async (app) => {
    await pause(app);
    app.open(question("Later?"));
  });
  await paused.answer();
  await paused.play("<escape>");
  await paused.pass(2_000);
  expect(paused.app.isFree()).toBe(true);
  const anyway = await waits((app) => app.anyway(() => app.open(question("Password?"))));
  await anyway.play("<escape>");
  await anyway.answer();
  expect(anyway.app.isFree()).toBe(false);
});

it("counts for a click as for a key", async () => {
  const click = async (meanwhile: string) => {
    const test = createTestApp({ size: [80, 24] });
    let letGo = () => {};
    const asks = async () => {
      await new Promise<void>((resolve) => (letGo = resolve));
      test.app.open(question("Really?"));
    };
    test.app.push(
      plainPage("Clicked", {
        body: (surface) => {
          surface.hit({ x: 0, y: 0, width: 20, height: 1 }, ({ action }) => {
            if (action === "press") void asks();
            return true;
          });
          return { above: 0, below: 0 };
        },
      }),
    );
    await test.pass(1);
    for (const action of ["press", "release"] as const) await test.send(mouse(action, 2, 2));
    if (meanwhile !== "") await test.play(meanwhile);
    letGo();
    await test.pass(1);
    return test.app.isFree();
  };
  expect(await click("")).toBe(false);
  expect(await click("<escape>")).toBe(true);
});

it("lets through what no key began", () => {
  const test = createTestApp();
  test.app.open(question("From a machine"));
  expect(test.app.isFree()).toBe(false);
});
