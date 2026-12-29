/** Stands in for `src/main.ts` until it exists: shows that a build starts, connects and answers. */
// oxlint-disable effecttsgo/global-console -- a plain script
import { licenses, version } from "../about.ts";
import { createClient } from "./index.ts";

const [, , option] = process.argv;
if (option === "--version") console.log(version);
else if (option === "--licenses") console.log(licenses);
else {
  const client = createClient();
  const { threads } = client.overview.get();
  console.log(`${threads.length} threads from disk after ${Math.round(performance.now())} ms`);
  client.overview.subscribe(() => {
    const { freshness, hosts, problem, threads: rows } = client.overview.get();
    if (problem !== null) console.log(problem);
    if (freshness !== "live" || hosts.length === 0) return;
    console.log(`${rows.length} threads after ${Math.round(performance.now())} ms`);
    void client.close();
  });
  const connected = await client.connectLocal();
  if (!connected.ok) {
    console.log(connected.message);
    await client.close();
  }
}
