/** What real Claude and Codex threads hold and the recordings never did. */
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";
import { at, createScene, entry } from "./scene.ts";
import * as scenes from "./scenes.ts";

const you = entry("message", "20:50", { from: "you", text: "Add a label" });
const tool = (
  label: string,
  own: Parameters<typeof entry<"tool">>[2] extends infer O ? Partial<O> : never = {},
) => entry("tool", "20:51", { label, startedAt: at("20:51"), endedAt: at("20:52"), ...own });

it("knows the command of Codex again without its shell and folder", async () => {
  const command = "sed -n '1,9p' a.js && cat package.json";
  const asked = `/usr/bin/zsh -lc "${command}"\ncwd /home/mathis/x`;
  const row = tool(asked.replace("\n", " "), { state: "running", endedAt: null });
  const scene = createScene([you, row], {
    thread: { running: true, requests: [scenes.approvalRequest({ detail: asked })] },
    row: { status: "approval" },
  });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  expect(test.screen.text().match(/package\.json/gu)).toHaveLength(1);
  await test.play("n");
  await test.pass(250);
  scene.change({ requests: [] }, [
    you,
    tool(command, { state: "failed" }),
    entry("notice", "20:52", { text: `Declined: ${asked.replace("\n", " ")}` }),
  ]);
  await test.pass(100);
  expect(test.screen.text()).toContain("✗ Declined sed -n");
  expect(test.screen.text()).not.toContain("Declined: ");
});

it("leaves out the agent's own names for asking, and what was allowed", async () => {
  const scene = createScene([
    you,
    tool("AskUserQuestion", { action: "other" }),
    entry("notice", "20:52", { text: "Approved for this session: npm test" }),
    entry("message", "20:52", { text: "Done." }),
  ]);
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  expect(test.screen.text()).toContain("Done.");
  expect(test.screen.text()).not.toMatch(/AskUserQuestion|Approved/u);
});

it("says that a change cannot be read before it is made, and since when it waits", async () => {
  const scene = createScene([you], {
    thread: { running: true },
    row: { updatedAt: at("20:10") },
  });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  scene.change({
    requests: [
      scenes.approvalRequest({ title: "Change these files?", detail: "src/a.js", reason: null }),
    ],
  });
  await test.pass(400);
  expect(test.screen.text()).toContain("T3 does not show the change before it is made.");
  expect(test.screen.text()).toContain("Waiting for you, now");
});

it("shows the change that an approval is about where T3 knows it", async () => {
  const patch = "--- a/src/a.js\n+++ b/src/a.js\n@@ -1,1 +1,1 @@\n-old words\n+new words";
  const scene = createScene([you], {
    thread: {
      running: true,
      requests: [
        scenes.approvalRequest({
          title: "Change these files?",
          detail: "src/a.js",
          about: "file-change",
        }),
      ],
    },
  });
  const client = {
    ...scene.client,
    open: (ref: Parameters<typeof scene.client.open>[0]) => ({
      ...scene.client.open(ref),
      proposedChange: async () => ({ ok: true as const, patch }),
    }),
  };
  const test = createTestApp({ client });
  await test.play(scene.keys);
  await test.pass(400);
  expect(test.screen.text()).toContain("new words");
  expect(test.screen.text()).not.toContain("T3 does not show");
});

it("counts a refusal only in the group it belongs to", async () => {
  const group = (startedAt: number, endedAt: number, label: string) =>
    entry("work", "20:51", { label, startedAt, endedAt });
  const request = scenes.approvalRequest({ id: RuntimeRequestId.make("late") });
  const scene = createScene([you], { thread: { running: true } });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  scene.change({ requests: [request] });
  const now = test.app.clock.now();
  await test.pass(30_000);
  await test.play("<tab>");
  await test.play("n");
  await test.pass(250);
  const later = test.app.clock.now();
  scene.change({ requests: [] }, [
    you,
    group(now, later, "Tried to run 1 command"),
    group(later, later, "Used 1 tool"),
  ]);
  await test.pass(100);
  expect(test.screen.text()).toContain("Tried to run 1 command, 1 declined");
  expect(test.screen.text()).not.toContain("Used 1 tool, ");
});

it("closes the turn again that it opened to show its agents", async () => {
  const agents = { active: 1, total: 1 };
  const fold = entry("fold", "20:51", { label: "Working", agents });
  const scene = createScene([you, { head: fold, rows: [tool("inside")] }], {
    thread: { running: true },
  });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(100);
  expect(test.screen.text()).toContain("inside");
  const done = { ...fold, label: "Worked for 6s", revision: 9 } as typeof fold;
  scene.change({ running: false }, [you, { head: done, rows: [tool("inside")] }]);
  await test.pass(100);
  expect(test.screen.text()).toContain("▸ Worked for 6s");
  expect(test.screen.text()).not.toContain("inside");
});

it("runs a command of the agent that is typed in full with one Enter", async () => {
  const scene = createScene([you]);
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys, "/compact");
  await test.pass(100);
  await test.play("<enter>");
  await test.pass(100);
  expect(scene.calls).toContain("send /compact send");
});

it("reads an agent that takes no messages, and stops it there", async () => {
  const running = tool("sleep 30", { state: "running", endedAt: null });
  const scene = createScene([you, running]);
  const parent = scene.client.overview.get().threads[1]!.ref;
  scene.change({ parent: { ref: parent, title: "Parent", kind: "subagent", readOnly: true } });
  const stopped: Array<string> = [];
  const self = scene.client.overview.get().threads[0]!.ref;
  const agent = {
    key: "self",
    depth: 0,
    label: "Child",
    model: "Haiku 5.5",
    state: "running" as const,
    progress: null,
    thread: self,
    elsewhere: null,
    startedAt: at("20:51"),
    endedAt: null,
    canStop: true,
  };
  const state = { loading: false, agents: [agent], working: 1 };
  const test = createTestApp({
    client: {
      ...scene.client,
      agents: () => ({
        get: () => state,
        subscribe: () => () => {},
        stop: async (key) => {
          stopped.push(key);
          return { ok: true };
        },
        close: () => {},
      }),
    },
  });
  await test.play(scene.keys);
  await test.pass(100);
  expect(test.screen.text()).toContain("● Working");
  expect(test.screen.row(23)).toContain("Tab write");
  await test.play("<ctrl+c><ctrl+c>");
  await test.pass(100);
  expect(stopped).toEqual(["self"]);
});
