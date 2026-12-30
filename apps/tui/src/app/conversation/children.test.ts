/** Subagents that ask, and commands that T3 answers itself. */
import { describe, expect, it } from "vite-plus/test";
import type { AgentRow } from "../../client/areas/agents/types.ts";
import { createSignal } from "../../client/signal.ts";
import { createFakeClient, type FakeClient } from "../../client/fake.ts";
import type { ThreadRef } from "../../client/types.ts";
import { createTestApp } from "../testing.ts";
import { at, behind, createScene, entry } from "./scene.ts";
import * as scenes from "./scenes.ts";

describe("a subagent that asks", () => {
  const setup = (state: AgentRow["state"]) => {
    const conversation = createFakeClient()
      .overview.get()
      .threads.find(({ title }) => title.startsWith("Add keyboard"))!.ref;
    const agent = (label: string, thread: ThreadRef | null = null) =>
      entry("subagent", "14:01", {
        label,
        state: "running",
        thread,
        startedAt: at("14:01"),
        endedAt: null,
      });
    const scene = createScene(
      [
        entry("message", "14:00", { from: "you", text: "Split this" }),
        agent("Watch the restore"),
        entry("message", "14:01", { text: "The second one now." }),
        agent("Check the display", conversation),
      ],
      { thread: { running: true }, row: { status: "approval" } },
    );
    const child = scene.client.overview
      .get()
      .threads.find(({ title }) => title.startsWith("Add keyboard"))!;
    const row: AgentRow = {
      key: "child",
      depth: 0,
      label: "Check the display",
      model: "Haiku 5.5",
      state,
      progress: null,
      thread: child.ref,
      elsewhere: null,
      startedAt: at("14:01"),
      endedAt: null,
      canStop: true,
    };
    const agents = createSignal({ loading: false, agents: [row], working: 1 });
    const client: FakeClient = {
      ...scene.client,
      agents: () => ({ ...agents, stop: async () => ({ ok: true }), close: () => {} }),
    };
    return { scene, client, child, agents };
  };

  // T3 only says of its own agents that they work.
  it.each(["waiting", "running"] as const)("is answered in its thread while %s", async (state) => {
    const { scene, client, child } = setup(state);
    const test = createTestApp({ client });
    await test.play(scene.keys);
    await test.pass(400);
    expect(test.screen.text()).toContain("! Pending Approval  Check the display");
    expect(test.screen.text().match(/2 subagents/gu)).toHaveLength(1);
    expect(test.screen.text()).toMatch(/\? Check the display/u);
    await test.play("<tab>", "Also look at the log", "<enter>");
    expect(scene.calls.some((call) => call.startsWith("send Also look at the log"))).toBe(true);
    expect(client.open(child.ref).get().requests).toHaveLength(1);
    await test.play("<tab>");
    await test.pass(400);
    await test.play("y");
    await test.pass(750);
    expect(client.open(child.ref).get().requests).toHaveLength(0);
    expect(scene.calls.some((call) => call.startsWith("decide"))).toBe(false);
    expect(test.screen.text()).not.toContain("Pending Approval");
  });
});

it("leaves the plan mode before it implements a plan here", async () => {
  const scene = scenes.plan();
  const { settings } = scene.client.open(scene.client.overview.get().threads[0]!.ref).get();
  scene.change({ settings: { ...settings, interactionMode: "plan" } });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  await test.play("1");
  await test.pass(750);
  expect(scene.calls).toEqual(expect.arrayContaining(["mode default", "implement here"]));
  expect(scene.calls.indexOf("mode default")).toBeLessThan(scene.calls.indexOf("implement here"));
});

describe("commands", () => {
  it("changes the mode with /plan and sends what follows, and offers it after /", async () => {
    const scene = scenes.held();
    const test = createTestApp({ client: scene.client });
    await test.play(scene.keys, "/pl");
    await test.pass(100);
    expect(test.screen.text()).toContain("Plans first, changes nothing");
    await test.play("an");
    expect(test.screen.row(23)).toContain("Enter run it");
    await test.play("<enter>");
    expect(scene.calls).toContain("mode plan");
    await test.play("/build Do it now", "<enter>");
    await test.pass(100);
    expect(scene.calls).toContain("mode default");
    expect(scene.calls.some((call) => call.startsWith("send Do it now"))).toBe(true);
    expect(scene.calls.some((call) => call.includes("/build"))).toBe(false);
  });

  it("says when the agent does not know a command", async () => {
    const test = createTestApp();
    await test.play("<ctrl+k>member<enter>", "/nonsense now");
    await test.pass(100);
    expect(test.screen.text()).toContain(
      "The agent does not know /nonsense, Enter sends it as text",
    );
    await test.play("<ctrl+u>", "/compact now");
    await test.pass(100);
    expect(test.screen.text()).not.toContain("does not know");
  });
});

it("counts only what ran", async () => {
  const call = (label: string, state: "done" | "stopped" | "declined") =>
    entry("tool", "14:00", {
      label,
      state,
      grouped: true,
      startedAt: at("14:00"),
      endedAt: at("14:01"),
    });
  const scene = createScene([
    entry("message", "13:59", { from: "you", text: "Go" }),
    behind(
      entry("work", "14:00", {
        label: "Ran 2 commands",
        stopped: 1,
        declined: 1,
        open: true,
        startedAt: at("14:00"),
        endedAt: at("14:01"),
      }),
      call("ls", "done"),
      call("sleep 100", "stopped"),
      call("rm -rf build", "declined"),
    ),
  ]);
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  expect(test.screen.text()).toContain("Ran 1 command, 1 stopped, 1 declined");
  await test.play("<escape>g<down><enter>");
  expect(test.screen.text()).toMatch(/▸ Ran 1 command, 1 stopped, 1 declined/u);
});

it("says why a delegate failed, not what it was called with", async () => {
  const scene = createScene(
    [
      entry("message", "13:59", { from: "you", text: "Go" }),
      entry("tool", "14:00", {
        label: "Delegate a task",
        action: "other",
        state: "failed",
        startedAt: at("14:00"),
        endedAt: at("14:01"),
      }),
    ],
    {
      details: {
        "Delegate a task":
          "title: Watch the restore\ntask: Watch it\n\nThis agent is not signed in.",
      },
    },
  );
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(100);
  expect(test.screen.text()).toContain("This agent is not signed in.");
  expect(test.screen.text()).not.toContain("title:");
});
