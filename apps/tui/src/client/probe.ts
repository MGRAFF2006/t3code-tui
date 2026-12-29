import { createClient } from "./index.ts";
const t0 = performance.now();
const c = createClient({ folder: process.argv[2]!, t3Home: process.argv[3]! });
console.log(
  "cached rows",
  c.overview.get().threads.length,
  "ms",
  (performance.now() - t0).toFixed(1),
  "rss",
  (process.memoryUsage().rss / 1e6).toFixed(0),
);
let n = 0;
c.overview.subscribe(() => {
  n++;
});
console.log(await c.connectLocal(), (performance.now() - t0).toFixed(0));
await new Promise((r) => setTimeout(r, 1500));
const o = c.overview.get();
console.log(o.freshness, o.problem, o.hosts, o.projects.length, n);
for (const r of o.threads)
  console.log(
    r.status,
    r.unread,
    r.woke,
    r.pinned,
    r.shelf,
    "|",
    r.title,
    "|",
    r.projectTitle,
    r.runningSince,
  );
for (const r of o.threads) {
  const h = c.open(r.ref);
  await new Promise((r) => setTimeout(r, 500));
  const s = h.get();
  console.log(
    r.title,
    s.freshness,
    s.loading,
    s.problem,
    s.feed.map((e) => e.type).join(" "),
    s.requests.length,
    s.queued.length,
    s.deliveries.join(),
    s.settings.modelLabel,
    s.contextUsedPercent,
    h.models.get().length,
  );
  h.close();
}
console.log("rss", (process.memoryUsage().rss / 1e6).toFixed(0));
await c.close();
