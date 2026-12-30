// oxlint-disable effecttsgo/node-builtin-import -- plain files
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import { keepReason, reasonText } from "./last-words.ts";

it("keeps why it ended, without addresses and tokens, one after the other", () => {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-tui-words-"));
  try {
    const folder = NodePath.join(root, "state");
    const error = new TypeError(
      "Cannot read label at https://nas.example/pair?token=abc of eyJhbGciOiJIUzI1NiIsInR5cCI6",
    );
    const file = keepReason(folder, reasonText(error, "0.2.1", 0))!;
    keepReason(folder, reasonText("the terminal closed", "0.2.1", 0));
    const text = NodeFS.readFileSync(file, "utf8");
    expect(text).toContain("TypeError: Cannot read label at (left out) of (left out)");
    expect(text).toContain("last-words.test.ts");
    expect(text).toContain("the terminal closed");
    expect(text).not.toMatch(/token|eyJ/u);
    expect(NodeFS.statSync(file).mode & 0o777).toBe(0o600);
  } finally {
    NodeFS.rmSync(root, { recursive: true, force: true });
  }
});

it("cannot steer the terminal that shows it later, and an older file becomes private too", () => {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-tui-words-"));
  try {
    NodeFS.writeFileSync(NodePath.join(root, "ended.txt"), "before\n", { mode: 0o644 });
    const error = new Error("\x1b]52;c;ZXZpbA==\x07 \x9b2J \u202e ü 🥋");
    error.name = "\x1b[2JError";
    const file = keepReason(root, reasonText(error, "0.2.1", 0))!;
    const text = NodeFS.readFileSync(file, "utf8");
    expect(text).toContain(String.raw`\u{1b}[2JError: \u{1b}]52;c;ZXZpbA==\u{7} \u{9b}2J \u{202e} ü 🥋`);
    // oxlint-disable-next-line no-control-regex -- that is what is looked for
    expect(text).not.toMatch(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/u);
    expect(NodeFS.statSync(file).mode & 0o777).toBe(0o600);
  } finally {
    NodeFS.rmSync(root, { recursive: true, force: true });
  }
});
