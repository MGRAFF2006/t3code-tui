/** A guest writes, a thread is shared, and a newer T3 asks for something this program does not know. */
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import type { GuestRequest } from "../../client/areas/guests/types.ts";
import type { Request } from "../../client/types.ts";
import { createTestApp } from "../testing.ts";
import { at, createScene, entry } from "./scene.ts";
import * as asks from "./scenes-asks.ts";

const you = entry("message", "20:50", { from: "you", text: "Look at the clock" });
const guest: GuestRequest = {
  kind: "guest",
  id: RuntimeRequestId.make("guest-1"),
  createdAt: at("20:55"),
  name: "Jonas",
  text: "Can you also make it blue?",
  attachments: [
    { id: "f", type: "file", name: "sketch.pdf", mimeType: "application/pdf", sizeBytes: 12_000 },
  ],
  blocked: null,
};

it("sends or dismisses what a guest wrote, never by words", async () => {
  for (const [key, call] of [
    ["y", "send guest"],
    ["n", "dismiss guest"],
  ] as const) {
    const scene = createScene([you], { thread: { guests: [guest] } });
    const test = createTestApp({ client: scene.client });
    await test.play(scene.keys);
    await test.pass(400);
    expect(test.screen.text()).toContain("? Guest Request  Jonas");
    expect(test.screen.text()).toContain("Can you also make it blue?");
    expect(test.screen.text()).toContain("[sketch.pdf]  12 kB");
    expect(test.screen.text()).toContain("with the permissions of this thread: Full access");
    await test.play("yes no");
    await test.pass(1_500);
    expect(scene.calls).not.toContain(call);
    await test.play("<ctrl+u><tab>", key);
    await test.pass(750);
    expect(scene.calls).toContain(call);
  }
});

it("leaves the box to its owner while a guest waits, and gives way to the agent", async () => {
  const scene = createScene([you], { thread: { running: true } });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  scene.change({ guests: [guest] });
  await test.pass(1_100);
  await test.play("n<enter>");
  await test.pass(100);
  expect(scene.calls.some((call) => call.startsWith("send n "))).toBe(true);
  expect(scene.calls).not.toContain("dismiss guest");
  scene.change({ requests: [asks.approvalRequest()] });
  await test.pass(100);
  expect(test.screen.text()).toContain("Pending Approval");
  expect(test.screen.text()).toContain("1 more after this");
});

it("declines or accepts what an agent asks for between machines", async () => {
  const offer = {
    kind: "move" as const,
    id: "offer-1",
    suggested: null,
    prompt: "Run the slow tests there",
  };
  for (const accepts of [false, true]) {
    const scene = createScene([you], { thread: { offers: [offer] } });
    const answers: Array<unknown> = [];
    const target = {
      environmentId: scene.client.overview.get().hosts[1]!.environmentId,
      label: "nas",
      blocked: null,
      projects: null,
    };
    const client = {
      ...scene.client,
      handOffTargets: async () => ({ ok: true as const, targets: [target] }),
      answerOffer: async (_ref: unknown, id: string, answer: unknown) => {
        answers.push([id, answer]);
        return { ok: true as const };
      },
    };
    const test = createTestApp({ client });
    await test.play(scene.keys);
    await test.pass(400);
    expect(test.screen.text()).toContain("? The agent asks  Go on at another machine");
    expect(test.screen.text()).toContain("It would go on with: Run the slow tests there");
    await test.play(accepts ? "y" : "n");
    await test.pass(750);
    if (!accepts) expect(answers).toEqual([["offer-1", { type: "decline" }]]);
    else {
      // Nothing is chosen for the person.
      expect(answers).toEqual([]);
      await test.play("<enter>");
      await test.pass(100);
      expect(answers).toEqual([["offer-1", { type: "move", environmentId: target.environmentId }]]);
    }
  }
});

it("shows a request that only a newer program knows, and leads to the browser", async () => {
  const strange = { kind: "hologram", id: "strange" } as unknown as Request;
  const scene = createScene([you], { thread: { running: true, requests: [strange] } });
  const test = createTestApp({ client: scene.client });
  await test.play(scene.keys);
  await test.pass(400);
  expect(test.screen.text()).toContain("does not know “hologram” yet");
  expect(test.screen.text()).toContain("b  Open it in the browser");
  await test.play("<tab>", "go on");
  expect(test.screen.text()).toContain("❯ go on");
});

it("makes a link after saying what it means, and shows it only for a moment", async () => {
  const test = createTestApp();
  await test.play("<ctrl+k>member<enter>", "<ctrl+k>share with guest<enter>");
  await test.pass(100);
  expect(test.screen.text()).toContain("The guest sees everything in this thread");
  await test.play("y");
  await test.pass(100);
  expect(test.screen.text()).toContain("https://fake.example/guest#••••");
  expect(test.screen.text()).not.toContain("FAKE-");
  await test.play("l");
  expect(test.screen.text()).toContain("FAKE-");
  await test.pass(5_100);
  expect(test.screen.text()).not.toContain("FAKE-");
  await test.play("<escape>");
  expect(test.screen.text()).toContain("Shared until ");
  // The old one ends, and that is said before.
  await test.play("<ctrl+k>share with guest<enter>");
  await test.pass(100);
  expect(test.screen.text()).toContain("The old link stops working at once");
  await test.play("n", "<ctrl+k>stop sharing<enter>");
  await test.pass(100);
  expect(test.screen.text()).not.toContain("Shared until ");
});
