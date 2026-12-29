// oxlint-disable effecttsgo/node-builtin-import -- the outbox under test is a folder
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "@effect/vitest";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { Atoms } from "./atoms.ts";
import { createOutbox } from "./outbox.ts";
import { createSender, type NewMessage } from "./send.ts";

const environmentId = EnvironmentId.make("env");
const message: NewMessage = {
  ref: { environmentId, threadId: ThreadId.make("thread") },
  text: "once",
  delivery: "send",
  modelSelection: null,
  runtimeMode: "full-access",
  interactionMode: "default",
  start: null,
};

/** A server that takes the first command but loses its answer, and later ones as `answer` says. */
function fakeServer(answer: "ok" | "refused") {
  const commandIds: Array<string> = [];
  const phase = Atom.make<string>("connected").pipe(Atom.keepAlive);
  const atoms = {
    presentations: { connectionPhaseAtom: () => phase },
    catalog: {
      catalogValueAtom: Atom.make({ isReady: true, entries: new Map([[environmentId, {}]]) }),
    },
    commands: {
      startTurn: {
        label: "start-turn",
        run: (_registry: unknown, target: { readonly input: { readonly commandId: string } }) =>
          Effect.suspend(() => {
            commandIds.push(target.input.commandId);
            if (answer === "refused")
              return Effect.fail({ _tag: "OrchestrationDispatchCommandError", message: "No." });
            return commandIds.length === 1 ? Effect.interrupt : Effect.succeed({ sequence: 1 });
          }),
      },
    },
  };
  return { atoms: atoms as unknown as Atoms, commandIds };
}

it("sends a message again under the same command id after a lost answer and a restart", async () => {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-outbox-"));
  const { atoms, commandIds } = fakeServer("ok");
  const start = () => {
    const registry = AtomRegistry.make();
    const outbox = createOutbox(folder);
    return { outbox, sender: createSender({ atoms, registry, outbox, hostLabel: () => "box" }) };
  };
  const before = start();
  const lost = await before.sender.send(message, () =>
    expect(
      createOutbox(folder)
        .get()
        .map((entry) => entry.text),
    ).toEqual(["once"]),
  );
  expect(lost).toMatchObject({ ok: true, state: "waiting" });
  before.sender.close();

  const after = start();
  await expect.poll(() => after.outbox.get().length).toBe(0);
  after.sender.close();
  expect(commandIds).toHaveLength(2);
  expect(commandIds[1]).toBe(commandIds[0]);
  expect(createOutbox(folder).get()).toEqual([]);
});

it("keeps a refused message and tries it again under a new command id", async () => {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tui-outbox-"));
  const { atoms, commandIds } = fakeServer("refused");
  const outbox = createOutbox(folder);
  const sender = createSender({
    atoms,
    registry: AtomRegistry.make(),
    outbox,
    hostLabel: () => "box",
  });
  expect(await sender.send(message, () => {})).toEqual({ ok: false, message: "No." });
  const entry = createOutbox(folder).get()[0]!;
  expect(entry).toMatchObject({ text: "once", problem: "No.", attempted: false });
  await sender.retry(entry.id);
  expect(new Set(commandIds).size).toBe(2);
  sender.close();
});
