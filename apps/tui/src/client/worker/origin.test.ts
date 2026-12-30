/** Whether what waits for the worker still knows which key began it, with a real thread at the other end. */
import * as NodeWorkerThreads from "node:worker_threads";
import { expect, it } from "vite-plus/test";
import { origin, runAs, type Work } from "../../origin.ts";
import { createBridge, type StartWorker } from "./bridge.ts";

/** Answers every call after a moment, and tells every watcher something with each. */
const ECHO = `
const { parentPort } = require("node:worker_threads");
let watch = null;
parentPort.on("message", (message) => {
  if (message.type === "watch") watch = message.watch;
  if (message.type !== "call") return;
  setTimeout(() => {
    if (watch !== null)
      parentPort.postMessage({ type: "state", watch, change: { first: true, fields: { n: message.call }, lists: {} } });
    parentPort.postMessage({ type: "answer", call: message.call, value: message.args[0] });
  }, 5);
});`;
const startEcho: StartWorker = (_input, receive, gone) => {
  const worker = new NodeWorkerThreads.Worker(ECHO, { eval: true });
  worker.on("message", receive);
  worker.on("exit", () => gone(null));
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a thread has no origin
  return { post: (message) => worker.postMessage(message), stop: () => void worker.terminate() };
};

it("survives every way to wait for an answer, and news belongs to nobody", async () => {
  const bridge = createBridge({ input: () => ({}) as never, onStored: () => {}, start: startEcho });
  const work = (): Work => ({ isHere: () => true });
  const [one, other] = [work(), work()];
  const seen: Array<readonly [string, unknown, unknown]> = [];
  const note = (how: string, wanted: unknown) => seen.push([how, origin(), wanted]);
  const news = bridge.watch("search", [null], { n: 0 });
  runAs(one, () => news.subscribe(() => note("news", "callback")));
  const ask = async (mine: Work, value: number) => {
    await bridge.call("settle", [value]);
    note("await", mine);
    await Promise.all([bridge.call("settle", [1]), news.call("send", [2])]);
    note("all", mine);
    await bridge.call("settle", [3]).then(() => note("then", mine));
    await bridge.call("settle", [4]).finally(() => note("finally", mine));
    for await (const each of [bridge.call("settle", [5]), bridge.call("settle", [6])]) {
      expect(each).toBeGreaterThan(4);
      note("for await", mine);
    }
  };
  // Two keys at once, so that neither gets the answers of the other.
  await Promise.all([runAs(one, () => ask(one, 1)), runAs(other, () => ask(other, 2))]);
  await bridge.close();
  expect(seen.filter(([, was, wanted]) => was !== wanted)).toEqual([]);
  expect(new Set(seen.map(([how]) => how)).size).toBe(6);
});
