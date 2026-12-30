// oxlint-disable effecttsgo/node-builtin-import -- the store under test is a folder
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it, onTestFinished } from "@effect/vitest";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { Atoms } from "./atoms.ts";
import { createAttachmentFiles } from "./attachments.ts";
import { createDrafts, storedDrafts } from "./drafts.ts";
import { thisClient } from "./files.ts";
import { createOutbox } from "./outbox.ts";
import { createSender, type NewMessage } from "./send.ts";
import { openStore } from "./store.ts";
import { createSignal } from "./signal.ts";

const noUploads = { uploads: createSignal({}), want: () => {}, retry: () => {} };

const environmentId = EnvironmentId.make("env");
const message = (text: string): NewMessage => ({
  id: `message-${text}`,
  ref: { environmentId, threadId: ThreadId.make("thread") },
  draftKey: "env:thread",
  text,
  delivery: "send",
  modelSelection: null,
  runtimeMode: "full-access",
  interactionMode: "default",
  attachments: [],
  sourcePlan: null,
  start: null,
});

type Answer = "lost" | "ok" | "refused";

/** A server that notes every command and answers in the given order, then always `ok`. */
function fakeServer(...answers: Array<Answer>) {
  const received: Array<{ commandId: string; text: string; freshContext?: boolean }> = [];
  const phase = Atom.make<string>("connected").pipe(Atom.keepAlive);
  const atoms = {
    presentations: { connectionPhaseAtom: () => phase },
    catalog: {
      catalogValueAtom: Atom.make({ isReady: true, entries: new Map([[environmentId, {}]]) }),
    },
    commands: {
      startTurn: {
        label: "start-turn",
        run: (
          _registry: unknown,
          {
            input,
          }: { input: { commandId: string; message: { text: string }; freshContext?: boolean } },
        ) =>
          Effect.suspend(() => {
            const { commandId, freshContext } = input;
            received.push({
              commandId,
              text: input.message.text,
              ...(freshContext === undefined ? {} : { freshContext }),
            });
            const answer = answers.shift() ?? "ok";
            if (answer === "refused")
              return Effect.fail({ _tag: "OrchestrationDispatchCommandError", message: "No." });
            return answer === "lost" ? Effect.interrupt : Effect.succeed({ sequence: 1 });
          }),
      },
    },
  };
  return { atoms: atoms as unknown as Atoms, received, phase };
}

const newFolder = () => {
  const path = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-store-"));
  onTestFinished(() => NodeFS.rmSync(path, { recursive: true, force: true }));
  return path;
};

function client(folder: string, atoms: Atoms, name = thisClient) {
  const store = openStore(folder, name);
  const drafts = createDrafts(store, { ...createAttachmentFiles(folder), ...noUploads });
  const outbox = createOutbox(store);
  const registry = AtomRegistry.make();
  const sender = createSender({
    atoms,
    registry,
    outbox,
    drafts: storedDrafts(store),
    onStored: (_id, draft) => draft && drafts.sent(draft.key, draft.text),
    attachments: { upload: async () => [], drop: () => {} },
    hostLabel: () => "box",
  });
  return {
    drafts,
    outbox,
    sender,
    registry,
    close: () => {
      sender.close();
      store.close();
    },
  };
}

it("sends a message again under the same command id after a lost answer and a restart", async () => {
  const folder = newFolder();
  const { atoms, received } = fakeServer("lost");
  const before = client(folder, atoms);
  const draft = before.drafts.open("env:thread");
  draft.set("once");
  before.drafts.flush();
  expect(await before.sender.send({ ...message("once"), fresh: true })).toMatchObject({
    state: "waiting",
  });
  expect(draft.get()).toBe("");
  // It may have arrived, which the page tells apart from a message that never left.
  expect(before.outbox.get()).toMatchObject([{ attempted: true, claimed: false }]);
  before.close();

  const after = client(folder, atoms);
  expect(after.drafts.open("env:thread").get()).toBe("");
  await expect.poll(() => after.outbox.get().length).toBe(0);
  after.close();
  expect(received).toHaveLength(2);
  expect(received[1]).toEqual(received[0]);
  expect(received[1]).toMatchObject({ freshContext: true });
});

it("keeps a refused message and tries it again under a new command id", async () => {
  const { atoms, received } = fakeServer("refused", "refused");
  const { outbox, sender, close } = client(newFolder(), atoms);
  expect(await sender.send(message("once"))).toEqual({ ok: false, message: "No." });
  const [entry] = outbox.get();
  expect(entry).toMatchObject({ text: "once", problem: "No.", attempted: false });
  await sender.retry(entry!.id);
  expect(new Set(received.map(({ commandId }) => commandId)).size).toBe(2);
  close();
});

it("keeps the order across two clients and never sends what one of them discarded", async () => {
  const folder = newFolder();
  const { atoms, received, phase } = fakeServer();
  const first = client(folder, atoms);
  // The same process stands for a second client that still runs.
  const second = client(folder, atoms, `${thisClient}-b`);
  for (const { registry } of [first, second]) registry.set(phase, "reconnecting");
  await first.sender.send(message("one"));
  await second.sender.send(message("two"));
  await first.sender.send(message("three"));
  const two = second.outbox.get().find((entry) => entry.text === "two")!;
  expect(second.sender.discard(two.id)).toEqual({ ok: true });

  for (const { registry } of [first, second]) registry.set(phase, "connected");
  await expect.poll(() => received.length).toBe(2);
  await expect.poll(() => createOutbox(openStore(folder, "1-0")).get().length).toBe(0);
  expect(received.map(({ text }) => text)).toEqual(["one", "three"]);
  first.close();
  second.close();
});
