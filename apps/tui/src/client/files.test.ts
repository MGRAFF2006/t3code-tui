// oxlint-disable effecttsgo/node-builtin-import -- file modes and a killed process are the subject
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it, onTestFinished, vi } from "@effect/vitest";
import { BearerConnectionCredential, CredentialStore } from "@t3tools/client-runtime/connection";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import { createAttachmentFiles } from "./attachments.ts";
import { createDrafts, queuedDraft } from "./drafts.ts";
import { createLines } from "./areas/lines/live.ts";
import { createPicks } from "./picks.ts";
import * as Storage from "./storage.ts";
import { openDatabase, openStore } from "./store.ts";
import { createSignal } from "./signal.ts";
import { clientFolders } from "./files.ts";
import { COMMAND, OLD_COMMAND } from "../name.ts";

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

it("keeps half-written lines by their name, of ended windows too, and never shows those of a running one", () => {
  const state = folder();
  const files = { ...createAttachmentFiles(state), ...noUploads };
  const env = EnvironmentId.make("env");
  const ended = createDrafts(openStore(state, "1-0"), files);
  createLines(ended).lineDraft(env, "diff:a:thread:src/a b.ts:12").set("why not");
  createLines(ended).lineDraft(env, "rename:a").set("Clock");
  ended.leave();
  const running = createDrafts(openStore(state), files);
  createLines(running).lineDraft(env, "diff:a:thread:src/b.ts:1").set("of another window");
  running.flush();

  const here = createLines(createDrafts(openStore(state, "1-1"), files));
  const lines = here.lineDrafts(env, "diff:a:thread:");
  let told = 0;
  lines.subscribe(() => (told += 1));
  expect(lines.get()).toEqual([{ name: "diff:a:thread:src/a b.ts:12", text: "why not" }]);
  const box = here.lineDraft(env, "diff:a:thread:src/a b.ts:12");
  expect(box.get()).toBe("why not");
  box.set("why not?");
  expect(lines.get()[0]?.text).toBe("why not?");
  box.set("");
  expect(told).toBeGreaterThan(1);
  expect(lines.get()).toEqual([]);
});

it("puts aside what a second ended window left in the same thread, and nothing of a running one", () => {
  const state = folder();
  const files = { ...createAttachmentFiles(state), ...noUploads };
  const env = EnvironmentId.make("env");
  const windows = ["1-0", "1-1"].map((id) => createDrafts(openStore(state, id), files));
  windows.map((window) => window.open("env:thread")).forEach((box, at) => box.set(`draft ${at}`));
  for (const window of windows) window.leave();
  const running = createDrafts(openStore(state), files);
  const here = createDrafts(openStore(state, "1-2"), files);
  const box = here.open("env:thread");
  running.open("env:thread").set("of a running window");
  running.flush();
  const kept = box.get();
  expect(here.stashOthers(box, env)).toBe(1);
  expect(here.stashOthers(box, env)).toBe(0);
  expect([kept, ...here.stash.get().map(({ text }) => text)].toSorted()).toEqual([
    "draft 0",
    "draft 1",
  ]);
  expect(running.open("env:thread").get()).toBe("of a running window");
});

it("moves files between boxes for good, and gives a second message and a refused one files of their own", async () => {
  const state = folder();
  const copies = createAttachmentFiles(state);
  const drafts = createDrafts(openStore(state, "1-0", 10), { ...copies, ...noUploads });
  const [here, there] = [drafts.open("new:one:project"), drafts.open("new:two:project")];
  const bytes = new TextEncoder().encode("a note");
  await here.attach({ name: "a.txt", bytes });
  await here.attach({ name: "b.txt", bytes });
  const [first] = here.attachments.get();
  there.takeFiles(here, new Set([first!.id]));
  drafts.leave();
  const next = createDrafts(openStore(state, "1-1", 10), { ...copies, ...noUploads });
  const names = (key: string) =>
    next
      .open(key)
      .attachments.get()
      .map(({ name }) => name);
  expect(names("new:one:project")).toEqual(["b.txt"]);
  expect(names("new:two:project")).toEqual(["a.txt"]);

  const sent = next.open("new:two:project").attachments.get();
  const second = copies.copy(sent);
  // The message is stored, and the machine refuses it.
  next.sent("new:two:project", "");
  next.open("new:two:project").putBack(sent);
  copies.drop(sent);
  for (const file of [...second, ...next.open("new:two:project").attachments.get()]) {
    expect(file.id).not.toBe(first!.id);
    expect(new TextDecoder().decode(await copies.read(file))).toBe("a note");
  }
  expect(names("new:two:project")).toEqual(["a.txt"]);
});

it("finds what a window left that ended after the thread was opened here", () => {
  const state = folder();
  const files = { ...createAttachmentFiles(state), ...noUploads };
  const here = createDrafts(openStore(state), files);
  const box = here.open("env:thread");
  const ended = createDrafts(openStore(state, "1-0"), files);
  ended.open("env:thread").set("begun in the old version");
  ended.leave();
  expect(box.get()).toBe("");
  box.takeOver();
  expect(box.get()).toBe("begun in the old version");
});

it("keeps what is typed, forgotten and cleared while another client holds the file", async () => {
  const state = folder();
  const files = { ...createAttachmentFiles(state), ...noUploads };
  const drafts = createDrafts(openStore(state, "1-0", 10), files);
  drafts.open("gone:thread").set("on a removed machine");
  drafts.open("env:other").set("half of it");
  drafts.flush();
  const holder = openDatabase(NodePath.join(state, "client.sqlite"));
  holder.exec("BEGIN IMMEDIATE");
  const box = drafts.open("env:thread");
  box.set("typed under the lock");
  drafts.open("env:other").set("sent meanwhile");
  drafts.forget("gone");
  drafts.sent("env:other", "sent meanwhile");
  drafts.flush();
  expect(box.get()).toBe("typed under the lock");
  expect([...drafts.keys.get()]).toEqual(["env:thread"]);
  // The program ends before the other one lets go.
  drafts.leave();
  const next = createDrafts(openStore(state, "1-1", 10), files);
  holder.exec("COMMIT");
  await expect.poll(() => next.keys.get().has("env:thread")).toBe(true);
  expect(next.open("env:thread").get()).toBe("typed under the lock");
  expect(next.of("gone")).toEqual([]);
  expect(next.of("env")).toEqual([{ key: "env:thread", text: "typed under the lock" }]);
});

it("keeps a change of a queued message for the next start, and gives it the place of the draft", async () => {
  const state = folder();
  const files = { ...createAttachmentFiles(state), ...noUploads };
  const key = queuedDraft({ environmentId: "env", threadId: "mcp:a thread" }, "run:1");
  const drafts = createDrafts(openStore(state, "1-0", 10), files);
  drafts.open(key).set("changed");
  drafts.leave();
  const next = createDrafts(openStore(state, "1-1", 10), files);
  // The list marks its thread.
  expect([...next.keys.get()].toSorted()).toEqual(["env:mcp:a thread", key].toSorted());
  const thread = next.open("env:mcp:a thread");
  thread.set("half a thought");
  expect(next.open(key).get()).toBe("changed");
  next.swap("env:mcp:a thread", key);
  expect(thread.get()).toBe("changed");
  expect(next.open(key).get()).toBe("half a thought");
});

it("keeps the chosen model of a thread for every window and after the end, also in a file of an older version", async () => {
  const state = folder();
  const ref = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("thread") };
  const selection = { instanceId: ProviderInstanceId.make("other"), model: "large" };
  const chosen = { selection, taken: false };
  const older = openStore(state, "1-0");
  older.database.exec("DROP TABLE picks; PRAGMA user_version = 1;");
  older.close();

  const first = createPicks(openStore(state, "1-0", 10));
  const second = createPicks(openStore(state, "1-1", 10));
  expect(second.get(ref)).toBe(null);
  const holder = openDatabase(NodePath.join(state, "client.sqlite"));
  holder.exec("BEGIN IMMEDIATE");
  first.set(ref, chosen);
  expect(first.get(ref)).toEqual(chosen);
  holder.exec("COMMIT");
  await expect.poll(() => second.get(ref)).toEqual(chosen);
  expect(createPicks(openStore(state, "1-2")).get(ref)).toEqual(chosen);
  // The first version that kept choices wrote only the model.
  holder.exec(`UPDATE picks SET selection = '${JSON.stringify(selection)}'`);
  await expect.poll(() => second.get(ref)).toEqual(chosen);
  expect(createPicks(openStore(state, "1-3")).get(ref)).toEqual(chosen);
  // Sent from one window, so no other one sends it again.
  second.set(ref, null);
  await expect.poll(() => first.get(ref)).toBe(null);
});

it("stays in the folders of its old name for whoever has them", () => {
  const all = folder();
  vi.stubEnv("XDG_STATE_HOME", all);
  onTestFinished(() => void vi.unstubAllEnvs());
  expect(clientFolders().state).toBe(NodePath.join(all, COMMAND));
  NodeFS.mkdirSync(NodePath.join(all, OLD_COMMAND));
  expect(clientFolders().state).toBe(NodePath.join(all, OLD_COMMAND));
  NodeFS.mkdirSync(NodePath.join(all, COMMAND));
  expect(clientFolders().state).toBe(NodePath.join(all, COMMAND));
});
