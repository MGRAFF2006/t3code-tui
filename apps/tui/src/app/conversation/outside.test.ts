/** The message in the person's own editor: it comes back, also after this client was ended meanwhile. */
// oxlint-disable effecttsgo/node-builtin-import -- a small program that plays the editor
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { createTestApp } from "../testing.ts";
import { createScene, entry } from "./scene.ts";

const scene = () => createScene([entry("message", "20:50", { from: "you", text: "Go" })]);
afterEach(() => vi.unstubAllEnvs());

function editor(script: string): void {
  const path = NodePath.join(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-editor-")),
    "edit",
  );
  NodeFS.writeFileSync(path, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  vi.stubEnv("VISUAL", "");
  vi.stubEnv("EDITOR", path);
}

it("takes what the editor wrote, and what it had when it was ended", async () => {
  for (const [ending, says] of [
    ["exit 0", null],
    ["kill -9 $$", "not sent"],
    ["exit 1", "did not end well"],
  ] as const) {
    const now = scene();
    const test = createTestApp({ client: now.client });
    await test.play(now.keys, "Look");
    await vi.dynamicImportSettled();
    editor(`printf ' at the clock' >> "$1"; ${ending}`);
    await test.play("<ctrl+k>write in your editor<enter>");
    await expect
      .poll(() => test.screen.text())
      .toContain(ending === "exit 1" ? "did not end well" : "❯ Look at the clock");
    if (says !== null) expect(test.screen.text()).toContain(says);
    if (ending === "exit 1") expect(test.screen.text()).toMatch(/❯ Look *\n/u);
  }
});

it("puts a text of an ended client back into the box, and what was begun there since aside", async () => {
  for (const [begun, base] of [
    ["", ""],
    ["Look", "Look"],
    ["Something else", "Look"],
  ] as const) {
    const now = scene();
    const test = createTestApp({ client: now.client });
    const { ref } = now.client.overview.get().threads[0]!;
    now.client.open(ref).draft.set(begun);
    const name = `message:${ref.environmentId}:${ref.threadId}`;
    test.app.kept.write(name, JSON.stringify([{ id: "1", text: "Look at the clock", base }]));
    await test.play(now.keys);
    await vi.dynamicImportSettled();
    await test.pass(100);
    expect(test.screen.text()).toContain("❯ Look at the clock");
    expect(test.app.kept.has(name)).toBe(false);
    expect(now.client.stash.get().map(({ text }) => text)).toEqual(
      begun === base ? [] : ["Something else"],
    );
  }
});
