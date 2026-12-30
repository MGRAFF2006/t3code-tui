/** A queued message is being edited, and meanwhile it starts, or somebody else changes or removes it. */
import { describe, expect, it } from "vite-plus/test";
import type { Attachment } from "../../client/types.ts";
import { createTestApp, type TestApp } from "../testing.ts";
import { createScene, entry } from "./scene.ts";

const said = (test: TestApp) =>
  test.screen.text().split("\n").slice(-3).join(" ").replace(/\s+/gu, " ");
const go = entry("message", "20:50", { from: "you", text: "Go" });
const queued = (text: string, attachments: ReadonlyArray<Attachment> = []) => ({
  ...entry("queued", "20:51", { text, attachments }),
  key: "run-2",
});
const message = (text: string) => ({
  ...entry("message", "20:52", { from: "you", text }),
  runId: "run-2" as never,
});
const NOT_SENT = "Yours is a new message now";
const ways = {
  started: { rows: [go, message("Then the tests")], says: "It started with the old text." },
  removed: { rows: [go], says: "It was removed elsewhere." },
  changed: { rows: [go, queued("Only the docs")], says: "It was changed elsewhere." },
};

function open(draft = "", attachments: ReadonlyArray<Attachment> = []) {
  const scene = createScene([go, queued("Then the tests", attachments)], {
    thread: { running: true, deliveries: ["send", "queue", "steer", "restart"] },
  });
  const test = createTestApp({ client: scene.client, settings: { enterWhileWorking: "queue" } });
  // With a draft Up belongs to its text, so the message is edited from the reading place.
  const begin = () =>
    draft === "" ? test.play(scene.keys, "<up>") : test.play(scene.keys, draft, "<escape>", "e");
  return { scene, test, begin };
}

describe("an edit of a message that leaves the queue", () => {
  it.each(Object.entries(ways))(
    "becomes a message of its own when it was %s",
    async (_name, { rows, says }) => {
      const { scene, test, begin } = open();
      await begin();
      await test.play(", and the docs", "<left><left><left><left>");
      scene.change({}, rows);
      await test.pass(100);
      expect(said(test)).toContain(`${says} ${NOT_SENT}`);
      expect(test.screen.text()).not.toContain("Edit the queued message");
      // The cursor is where it was, and Enter that was meant to save sends nothing.
      await test.play("new ", "<enter>");
      expect(scene.calls.filter((call) => call.startsWith("send"))).toEqual([]);
      await test.pass(1_000);
      await test.play("<enter>");
      expect(scene.calls).toContain("send Then the tests, and the new docs queue");
      expect(scene.calls.some((call) => call.startsWith("edit"))).toBe(false);
    },
  );

  it("stays as the draft of the thread after Esc, and what was in the box before is put aside", async () => {
    const { scene, test, begin } = open("half a thought");
    await begin();
    await test.play(", and the docs");
    scene.change({}, ways.started.rows);
    await test.pass(100);
    expect(said(test)).toContain("the draft is put aside. ^S in an empty box brings it back.");
    expect(test.client.stash.get()).toMatchObject([{ text: "half a thought" }]);
    await test.play("<escape>");
    expect(test.screen.text()).toContain("   Then the tests, and the docs");
    expect(scene.client.open(test.app.page().thread!()!).draft.get()).toBe(
      "Then the tests, and the docs",
    );
  });

  it("is only left when nothing was changed, and shows what another window wrote", async () => {
    const { scene, test, begin } = open("half a thought");
    await begin();
    scene.change({}, ways.changed.rows);
    await test.pass(100);
    expect(test.screen.text()).toContain("❯ Only the docs");
    expect(said(test)).toContain("This is its text now.");
    scene.change({}, ways.removed.rows);
    await test.pass(100);
    expect(said(test)).toContain("It was removed elsewhere.");
    expect(test.screen.text()).toContain("   half a thought");
    expect(test.client.stash.get()).toEqual([]);
  });

  it("comes back with ^Z after Esc, also when the message has started since", async () => {
    const { scene, test, begin } = open();
    await begin();
    await test.play(", and the docs", "<escape>");
    expect(said(test)).toContain("^Z takes it up again");
    scene.change({}, ways.started.rows);
    await test.play("<ctrl+z>");
    await test.pass(100);
    expect(said(test)).toContain(NOT_SENT);
    expect(test.screen.text()).toContain("❯ Then the tests, and the docs");
  });

  it("gives new files back too, whether it still waits or has started", async () => {
    for (const isStarted of [false, true]) {
      const { scene, test, begin } = open();
      await begin();
      await test.send({ type: "paste", text: "/tmp/plan.png" });
      await test.pass(100);
      await test.play("<escape>");
      expect(said(test)).toContain("^Z takes it up again");
      if (isStarted) scene.change({}, ways.started.rows);
      await test.play("<ctrl+z>");
      await test.pass(100);
      expect(test.screen.text()).toMatch(/❯ Then the tests ?\[Image 1: plan\.png/u);
      if (isStarted) {
        const { draft } = scene.client.open(test.app.page().thread!()!);
        expect(draft.attachments.get()).toMatchObject([{ name: "plan.png" }]);
        continue;
      }
      await test.play("<enter>");
      expect(scene.calls).toContain("edit Then the tests plan.png");
      // Left again, and then edited anew: nothing of it comes back.
      await test.play("<up>");
      expect(test.screen.text()).toMatch(/❯ Then the tests *\n/u);
    }
  });

  it("waits while the machine is away", async () => {
    const { scene, test, begin } = open();
    await begin();
    await test.play(", and the docs");
    const home = test.app.overview().hosts[0]!.environmentId;
    test.client.fake.disconnect(home);
    scene.change({}, ways.removed.rows);
    await test.pass(100);
    expect(test.screen.text()).toContain("Edit the queued message");
    test.client.fake.reconnect(home);
    await test.pass(100);
    expect(test.screen.text()).toContain("❯ Then the tests, and the docs");
    expect(test.screen.text()).not.toContain("Edit the queued message");
  });

  it("does not say any more that the machine is away once it is back", async () => {
    const { scene } = open();
    let isAway = true;
    const editQueued = async () => ({ ok: !isAway, message: "" }) as never;
    const test = createTestApp({
      client: { ...scene.client, open: (ref) => ({ ...scene.client.open(ref), editQueued }) },
    });
    await test.play(scene.keys, "<up>", ", and the docs");
    const home = test.app.overview().hosts[0]!.environmentId;
    test.client.fake.disconnect(home);
    await test.play("<enter>");
    await test.pass(100);
    expect(said(test)).toContain("Your change is still in the box.");
    isAway = false;
    test.client.fake.reconnect(home);
    await test.pass(100);
    expect(said(test)).not.toContain("still in the box");
    expect(test.screen.text()).toContain("❯ Then the tests, and the docs");
  });

  it("goes on after a restart of the page, and is dropped when it was saved after all", async () => {
    const { scene, test, begin } = open();
    await begin();
    await test.play(", and the docs", "<ctrl+k>member<enter>", "<ctrl+k>golden<enter>");
    expect(said(test)).toContain("Here is your change again.");
    await test.play("!", "<ctrl+k>member<enter>");
    scene.change({}, [go, queued("Then the tests, and the docs!")]);
    await test.play("<ctrl+k>golden<enter>");
    expect(test.screen.text()).toContain("❯ Ask anything");
  });

  it("is said on the way back when it happened behind another page", async () => {
    const { scene, test, begin } = open();
    await begin();
    await test.play(", and the docs", "<ctrl+k>member<enter>");
    scene.change({}, ways.started.rows);
    await test.pass(100);
    expect(said(test)).not.toContain("It started");
    await test.play("<ctrl+k>golden<enter>");
    expect(said(test)).toContain(NOT_SENT);
    expect(test.screen.text()).toContain("❯ Then the tests, and the docs");
  });

  it("is taken for its own when the queue still shows the old text", async () => {
    const { scene, test, begin } = open();
    await begin();
    await test.play(", and the docs", "<enter>", "<up>");
    expect(test.screen.text()).toContain("❯ Then the tests, and the docs");
    scene.change({}, [go, queued("Then the tests, and the docs")]);
    await test.pass(100);
    expect(test.screen.text()).toContain("Edit the queued message");
  });
});
