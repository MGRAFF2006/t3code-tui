// oxlint-disable effecttsgo/node-builtin-import -- file modes and a killed process are the subject
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "@effect/vitest";
import { BearerConnectionCredential, CredentialStore } from "@t3tools/client-runtime/connection";
import * as Effect from "effect/Effect";
import { createDrafts } from "./drafts.ts";
import * as Storage from "./storage.ts";

const folder = () => NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-files-"));
const mode = (path: string) => (NodeFS.statSync(path).mode & 0o777).toString(8);

it.effect("keeps credentials in files only their owner can read", () =>
  Effect.gen(function* () {
    const config = NodePath.join(folder(), "config");
    yield* CredentialStore.ConnectionCredentialStore.pipe(
      Effect.flatMap((store) => store.put("box", new BearerConnectionCredential({ token: "t" }))),
      Effect.provide(Storage.layer(config)),
    );
    expect(mode(config)).toBe("700");
    expect(NodeFS.readdirSync(config)).toEqual(["connections.json"]);
    expect(mode(Storage.machinesFile(config))).toBe("600");
  }),
);

it("gives a killed client's draft to the next one, but never a running client's", () => {
  const state = folder();
  const killed = NodeChildProcess.spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { createDrafts } = await import(${JSON.stringify(NodePath.join(import.meta.dirname, "drafts.ts"))});
       createDrafts(${JSON.stringify(state)}).open("env:thread").set("half a thought");
       setTimeout(() => process.kill(process.pid, "SIGKILL"), 400);`,
    ],
    { encoding: "utf8" },
  );
  expect(killed.signal).toBe("SIGKILL");

  const next = createDrafts(state);
  expect(next.keys.get().has("env:thread")).toBe(true);
  expect(next.open("env:thread").get()).toBe("half a thought");
  // This process still runs, so a client beside it starts empty and writes a file of its own.
  const beside = createDrafts(state, "1-0").open("env:thread");
  expect(beside.get()).toBe("");
  beside.set("mine");
  expect(next.open("env:thread").get()).toBe("half a thought");
});
