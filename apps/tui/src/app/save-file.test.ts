// oxlint-disable effecttsgo/node-builtin-import -- plain files
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { isTaken, saveFile, saveNew } from "./save-file.ts";

let folder = "";
beforeEach(() => void (folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-save-"))));
afterEach(() => NodeFS.rmSync(folder, { recursive: true, force: true }));
const at = (name: string) => NodePath.join(folder, name);
const text = (value: string) => new TextEncoder().encode(value);
const read = (name: string) => NodeFS.readFileSync(at(name), "utf8");

it("never writes through a link that waits at the name, also one that leads nowhere", async () => {
  NodeFS.symlinkSync(at("victim"), at("copy.txt"));
  expect(await isTaken(at("copy.txt"))).toBe(true);
  expect(await saveFile(at("copy.txt"), text("new"), { replace: false })).toBe(false);
  expect(await saveNew(at("copy.txt"), text("new"))).toBe(at("copy (2).txt"));
  expect(NodeFS.existsSync(at("victim"))).toBe(false);
  // After a yes the link goes, and what it leads to stays.
  NodeFS.writeFileSync(at("victim"), "old");
  expect(await saveFile(at("copy.txt"), text("new"), { replace: true })).toBe(true);
  expect([read("victim"), read("copy.txt")]).toEqual(["old", "new"]);
});

it("is only readable for the person, and leaves nothing behind when the source breaks off", async () => {
  await saveFile(at("mine.txt"), text("new"), { replace: false });
  expect(NodeFS.statSync(at("mine.txt")).mode & 0o777).toBe(0o600);
  async function* breaking() {
    yield text("half");
    throw new Error("gone");
  }
  await expect(saveFile(at("other.txt"), breaking(), { replace: false })).rejects.toThrow("gone");
  expect(NodeFS.readdirSync(folder)).toEqual(["mine.txt"]);
});
