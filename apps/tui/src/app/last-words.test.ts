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
