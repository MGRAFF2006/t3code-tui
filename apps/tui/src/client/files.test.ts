// oxlint-disable effecttsgo/node-builtin-import -- file modes and a killed process are the subject
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it, onTestFinished } from "@effect/vitest";
import { BearerConnectionCredential, CredentialStore } from "@t3tools/client-runtime/connection";
import * as Effect from "effect/Effect";
import { createAttachmentFiles } from "./attachments.ts";
import { createDrafts } from "./drafts.ts";
import * as Storage from "./storage.ts";
import { openStore } from "./store.ts";
import { createSignal } from "./signal.ts";

const noUploads = { uploads: createSignal({}), want: () => {}, retry: () => {} };

const folder = () => {
  const path = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-files-"));
  onTestFinished(() => NodeFS.rmSync(path, { recursive: true, force: true }));
  return path;
};
const mode = (path: string) => (NodeFS.statSync(path).mode & 0o777).toString(8);
const modes = (path: string) =>
  new Set(NodeFS.readdirSync(path).map((name) => mode(NodePath.join(path, name))));

it.effect("keeps credentials, drafts and messages in files only their owner can read", () =>
  Effect.gen(function* () {
    const root = folder();
    const config = NodePath.join(root, "config");
    yield* CredentialStore.ConnectionCredentialStore.pipe(
      Effect.flatMap((store) => store.put("box", new BearerConnectionCredential({ token: "t" }))),
      Effect.provide(Storage.layer(config)),
    );
    const state = NodePath.join(root, "state");
    const store = openStore(state);
    const drafts = createDrafts(store, { ...createAttachmentFiles(state), ...noUploads });
    drafts.open("env:thread").set("private");
    drafts.flush();
    for (const path of [config, state]) {
      expect(mode(path)).toBe("700");
      expect(modes(path)).toEqual(new Set(["600"]));
    }
    store.close();
  }),
);

it("gives a killed client's draft to the next one, but never a running client's", () => {
  const state = folder();
  const module = (name: string) => JSON.stringify(NodePath.join(import.meta.dirname, name));
  const killed = NodeChildProcess.spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { openStore } = await import(${module("store.ts")});
       const { createDrafts } = await import(${module("drafts.ts")});
       createDrafts(openStore(${JSON.stringify(state)}), {}).open("env:thread").set("half a thought");
       setTimeout(() => process.kill(process.pid, "SIGKILL"), 400);`,
    ],
    { encoding: "utf8" },
  );
  expect(killed.signal).toBe("SIGKILL");

  const files = createAttachmentFiles(state);
  const next = createDrafts(openStore(state), { ...files, ...noUploads });
  expect(next.keys.get().has("env:thread")).toBe(true);
  expect(next.open("env:thread").get()).toBe("half a thought");
  // This process still runs, so a client beside it starts empty and writes a draft of its own.
  const beside = createDrafts(openStore(state, "1-0"), { ...files, ...noUploads }).open(
    "env:thread",
  );
  expect(beside.get()).toBe("");
  beside.set("mine");
  expect(next.open("env:thread").get()).toBe("half a thought");
});
