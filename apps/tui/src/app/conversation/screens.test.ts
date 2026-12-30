/** How every kind of entry and request looks at every size. The scenes are those of the approved design. */
import { describe, expect, it } from "vite-plus/test";
import { createTestApp } from "../testing.ts";
import type { Scene } from "./scene.ts";
import * as asks from "./scenes-asks.ts";
import * as scenes from "./scenes.ts";

const SIZES = [
  [60, 15],
  [80, 24],
  [120, 40],
  [200, 50],
] as const;

interface Shown {
  readonly scene: () => Scene;
  readonly keys?: ReadonlyArray<string>;
  readonly offline?: boolean;
  /** One size is enough where only a detail differs from another screen. */
  readonly once?: boolean;
}

const TYPED = "Zeig die Restzeit auch auf dem großen Display";
const SCREENS: Readonly<Record<string, Shown>> = {
  thread: { scene: () => scenes.thread({ queued: true }), keys: [TYPED] },
  reading: { scene: scenes.reading, keys: ["<escape>"] },
  tools: { scene: scenes.tools, keys: ["<escape><up><up><up><up><up><up><up>"] },
  "tools-output": { scene: scenes.tools, keys: ["<escape>", "<up><up><up><up>", "<enter>"] },
  blocks: { scene: scenes.blocks, keys: ["<ctrl+f>member"] },
  "blocks-tasks": { scene: scenes.blocks, keys: ["<escape>g", "<down><enter>"], once: true },
  approval: { scene: () => asks.approval() },
  redirect: {
    scene: () => asks.approval(),
    keys: ["<tab>", "Not on the backup host. Test it with the copy in ~/homelab/test first."],
  },
  "approval-long": {
    scene: () =>
      asks.approval(
        asks.approvalRequest({
          detail: Array.from({ length: 40 }, (_, at) => `step ${at + 1} --quiet`).join(" && \\\n"),
        }),
      ),
    keys: ["<space>"],
  },
  "approval-hidden": {
    scene: () => asks.approval(asks.approvalRequest({ detail: "rm -rf ./build‮/​ ./src" })),
    once: true,
  },
  "approval-loading": {
    scene: () =>
      asks.approval(
        asks.approvalRequest({
          loading: true,
          detail: null,
          reason: null,
          decisions: asks.approvalRequest().decisions.slice(-1),
        }),
      ),
    once: true,
  },
  question: { scene: asks.question },
  "question-several": { scene: asks.question, keys: ["2<enter>", "13"], once: true },
  plan: { scene: scenes.plan },
  secret: { scene: asks.secret, keys: ["ada<enter>", "not a real one"] },
  report: { scene: asks.report, keys: ["2"], once: true },
  setup: { scene: scenes.setup },
  "setup-failed": { scene: () => scenes.setup("failed"), once: true },
  held: { scene: scenes.held, keys: ["<escape><up>"] },
  offline: { scene: scenes.offline, offline: true },
};

const cases = Object.entries(SCREENS).flatMap(([name, shown]) =>
  SIZES.filter(([columns]) => !shown.once || columns === 80).map((size) => ({
    name: `${name}-${size.join("x")}`,
    size,
    ...shown,
  })),
);

describe("conversation", () => {
  it.each(cases)("$name", async ({ name, size, scene, keys = [], offline = false }) => {
    const { client, keys: open } = scene();
    const test = createTestApp({ size, client });
    await test.play(open);
    await test.pass(5_000);
    if (offline) {
      client.fake.disconnect(client.overview.get().hosts[0]!.environmentId);
      await test.pass(0);
    }
    for (const key of keys) {
      await test.play(key);
      await test.pass(0);
    }
    await expect(test.screen.snapshot()).toMatchFileSnapshot(`./screens/${name}.txt`);
  });
});
