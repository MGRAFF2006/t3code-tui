/** What becomes of a start that T3 refused, and of the models one message went to. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { NOWHERE } from "../half-written.ts";
import { createTestApp, type TestApp } from "../testing.ts";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => void vi.useRealTimers());

const REASON = "The branch is gone.";
const box = (test: TestApp) => {
  const text = test.screen.text();
  return text
    .slice(text.lastIndexOf("❯ ") + 2)
    .split("\n", 1)[0]!
    .trim();
};
const threads = (test: TestApp, title: string) =>
  test.app.overview().threads.filter((row) => row.title.startsWith(title));
const picture = (test: TestApp) => test.send({ type: "paste", text: "/tmp/foto.png" });
const wait = async (test: TestApp) => {
  await vi.advanceTimersByTimeAsync(2_000);
  await test.pass(500);
};

describe("a refused start", () => {
  it("leaves the text once, on the page, with files, options and the reason", async () => {
    const test = createTestApp({ size: [100, 34] });
    await test.play("<ctrl+n>", "<ctrl+o>plan<enter>", "Fix it ");
    await picture(test);
    test.client.fake.refuseStart(REASON);
    await test.play("<enter>");
    await wait(test);
    expect(threads(test, "Fix it")).toEqual([]);
    expect(box(test)).toContain("Fix it");
    expect(test.screen.text().match(/foto\.png/gu)).toHaveLength(1);
    expect(test.screen.text()).toContain(REASON);
    expect(test.screen.text()).toMatch(/Mode +Plan|, Plan/u);
    // Sent again there is one thread, and its message has the file.
    await test.play("<enter>");
    await wait(test);
    const [thread, ...others] = threads(test, "Fix it");
    expect(others).toEqual([]);
    const entries = test.client.open(thread!.ref).get().entries;
    expect(
      entries.flatMap((entry) => (entry.kind === "message" ? entry.attachments : [])),
    ).toHaveLength(1);
  });

  it("waits once in the list when something else is written by then, or the page is left", async () => {
    for (const keys of ["Next one", "<escape>"]) {
      const test = createTestApp({ size: [100, 34] });
      test.client.fake.latency(500);
      test.client.fake.refuseStart(REASON);
      await test.play("<ctrl+n>Fix it<enter>");
      await test.play(keys);
      await wait(test);
      expect(threads(test, "Fix it")).toMatchObject([{ unsent: true, status: "failed" }]);
      expect(test.screen.text()).toContain("It waits in the list");
      if (keys === "<escape>") await test.play("<ctrl+n>");
      expect(box(test)).toEqual(
        keys === "<escape>" ? expect.stringContaining("Ask anything") : keys,
      );
    }
  });

  it("is on the page once after an end at any point of the way back", async () => {
    const first = createTestApp({ size: [100, 34] });
    await first.play("<ctrl+n>Fix it");
    const flight = first.client.lineDraft(NOWHERE, "starting-thread");
    first.client.fake.refuseStart(REASON);
    first.client.fake.latency(500);
    await first.play("<enter>");
    const sent = flight.get();
    expect(sent).toContain("Fix it");
    await wait(first);
    expect(flight.get()).toBe("");
    first.app.stop();
    first.client.fake.latency(0);
    // What is noted of the message on its way is the last thing that goes.
    for (const isThere of [false, true]) {
      if (isThere) flight.set(sent);
      const next = createTestApp({
        client: { ...first.client },
        file: first.file,
        size: [100, 34],
      });
      await next.play("<ctrl+n>");
      expect(next.screen.text().match(/Fix it/gu)).toHaveLength(1);
      expect(threads(next, "Fix it")).toEqual([]);
      next.app.stop();
    }
  });
});

describe("several models", () => {
  const compare = async (test: TestApp) => {
    await test.play(
      "<ctrl+n>Compare",
      "<ctrl+k>send to several<enter>",
      "sonnet<enter>",
      "<escape>",
    );
    expect(test.screen.text()).toMatch(/Models +2 of them/u);
  };

  it("hold for one message, and the next one goes to the first of them", async () => {
    for (const send of ["<enter>", "<ctrl+s>"]) {
      const test = createTestApp({ size: [100, 34] });
      await compare(test);
      await test.play(send);
      await wait(test);
      expect(threads(test, "Compare")).toHaveLength(2);
      if (test.app.page().key !== "new-thread") await test.play("<ctrl+n>");
      expect(test.screen.text()).not.toContain("2 of them");
      await test.play("Alone<enter>");
      await wait(test);
      expect(threads(test, "Alone")).toHaveLength(1);
    }
  });

  it("all refused come back as one text for all of them", async () => {
    const test = createTestApp({ size: [100, 34] });
    await compare(test);
    test.client.fake.refuseStart(REASON);
    test.client.fake.refuseStart(REASON);
    await test.play("<enter>");
    await wait(test);
    expect(threads(test, "Compare")).toEqual([]);
    expect(box(test)).toBe("Compare");
    expect(test.screen.text()).toContain("2 of them");
  });
});
