/**
 * Prints one line of numbers for a start against a real server: when the threads are there, how late the keyboard was at
 * worst, and what a long streaming thread costs. Runs from source, as a bundle and as a compiled program.
 *   measure.ts FOLDER T3_HOME [LONG_THREAD_TITLE]
 */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date, effecttsgo/global-console -- a plain script
import * as NodePerfHooks from "node:perf_hooks";
import { createClient } from "./index.ts";
import type { Signal } from "./types.ts";

const [, , folder = "", t3Home = "", title = "Long thread"] = process.argv;
const TICK = 2;
const { performance } = NodePerfHooks;

/** A key would have had to wait as long as this timer does. */
let last = performance.now();
let worst = 0;
setInterval(() => {
  const now = performance.now();
  worst = Math.max(worst, now - last - TICK);
  last = now;
}, TICK);
const longest = () => {
  const found = Math.round(worst);
  worst = 0;
  return found;
};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = <A>(source: Signal<A>, wanted: (value: A) => boolean) =>
  new Promise<void>((resolve) => {
    const stop = source.subscribe(() => {
      if (!wanted(source.get())) return;
      stop();
      resolve();
    });
    if (wanted(source.get())) {
      stop();
      resolve();
    }
  });
const megabytes = () => Math.round(process.memoryUsage.rss() / 1024 / 1024);

const client = createClient({ folder, t3Home });
const created = Math.round(performance.now());
await client.connectLocal();
await until(client.overview, (value) => value.freshness === "live" && value.hosts.length > 0);
const live = Math.round(performance.now());
const startBlock = longest();
await pause(1_500);
const memory = megabytes();
longest();

const row = client.overview.get().threads.find((entry) => entry.title === title);
let thread = {};
if (row) {
  const opening = performance.now();
  const handle = client.open(row.ref);
  await until(handle, (value) => value.freshness === "live" && !value.loading);
  const opened = Math.round(performance.now() - opening);
  const messages = () => handle.get().entries.filter((entry) => entry.kind === "message").length;
  while (messages() < 200 && handle.get().hasEarlier) await handle.loadEarlier();
  await pause(500);
  const openBlock = longest();
  let updates = 0;
  const text = `Stream ${Date.now()}`;
  await handle.setModel({ instanceId: "devReplay", model: "bench-stream" } as never);
  await handle.send(text, "send");
  await until(handle, (value) => value.running);
  await pause(1_000);
  longest();
  const stop = handle.subscribe(() => (updates += 1));
  const before = process.cpuUsage();
  await pause(5_000);
  const { user, system } = process.cpuUsage(before);
  stop();
  thread = {
    messages: messages(),
    openMs: opened,
    openBlock,
    updatesPerSecond: updates / 5,
    cpuPercent: Number(((user + system) / 50_000).toFixed(1)),
    streamBlock: longest(),
    memoryAfter: megabytes(),
  };
  await handle.interrupt();
}
console.log(JSON.stringify({ created, live, startBlock, memory, ...thread }));
await client.close();
process.exit(0);
