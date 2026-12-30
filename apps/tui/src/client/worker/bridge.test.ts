import { expect, it } from "@effect/vitest";
import { createBridge, type StartWorker } from "./bridge.ts";
import type { FromWorker, ToWorker } from "./protocol.ts";

/** Workers a test speaks for. */
function workers() {
  const started: Array<{
    readonly sent: Array<ToWorker>;
    readonly say: (message: FromWorker) => void;
    readonly die: () => void;
  }> = [];
  const start: StartWorker = (_input, say, die) => {
    const sent: Array<ToWorker> = [];
    started.push({ sent, say, die: () => die(new Error("gone")) });
    return { post: (message) => void sent.push(message), stop: () => {} };
  };
  const bridge = createBridge({ input: () => ({}) as never, onStored: () => {}, start });
  return { started, bridge };
}

it("opens everything again in a new worker, once, and leaves no call without an answer", async () => {
  const { started, bridge } = workers();
  const thread = bridge.watch("search", [null], { query: "", kept: true });
  const plain = bridge.call("settle", []);
  const sent = thread.call("send", [], { id: "m1", stored: { ok: true, state: "waiting" } });
  const lost = thread.call("send", [], { id: "m2", stored: { ok: true, state: "waiting" } });
  const text = thread.call("detail", [], { otherwise: null });
  started[0]!.say({ type: "stored", id: "m1", draft: null });
  started[0]!.die();

  expect(await sent).toEqual({ ok: true, state: "waiting" });
  expect(await plain).toMatchObject({ ok: false });
  expect(await lost).toMatchObject({ ok: false });
  expect(await text).toBeNull();
  expect(bridge.problem.get()).toContain("starts again");
  expect(started[1]!.sent).toEqual([started[0]!.sent[0]]);
  // A dead worker's late words change nothing.
  const watch = (started[0]!.sent[0] as { readonly watch: number }).watch;
  const change = { first: true, fields: { query: "late" }, lists: {} };
  started[0]!.say({ type: "state", watch, change });
  expect(thread.get().query).toBe("");
  started[1]!.say({ type: "state", watch, change });
  expect(thread.get()).toEqual({ query: "late", kept: true });

  started[1]!.die();
  expect(started).toHaveLength(2);
  expect(bridge.problem.get()).toContain("twice");
  expect(await bridge.call("settle", [])).toMatchObject({ ok: false });
});
