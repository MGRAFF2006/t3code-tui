/** `--fake`: the whole program on made-up data, without a server. `--fake=slow` and others show how it behaves then. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- a demo outside of any Effect runtime
import { createFakeClient, FAKE_NOW, type FakeClient } from "../client/fake.ts";
import type { T3Client } from "../client/types.ts";
import type { Demo } from "./demo-names.ts";
import type { Clock } from "./types.ts";

const STEP_MS = 400;
const MANY = 200;
const TITLES = [
  "Fix the flaky bracket test",
  "Überarbeite die Wettkampfordnung für U15",
  "大会の結果ページを日本語でも表示する",
  "Move the backup job to the new disk and check that every dataset arrives complete",
  "🥋 Belt exam list as PDF",
];

export function demoClient(demo: Demo): { readonly client: T3Client; readonly clock: Clock } {
  const client: FakeClient = createFakeClient({
    cached: demo === "cached" || demo === "slow",
    // A laptop with nothing open, and the machine with the work is known through it.
    ...(demo === "away" && { away: "answers" }),
    ...(demo === "silent" && { away: "silent" }),
  });
  if (demo === "away" || demo === "silent") client.fake.latency(700);
  const { fake } = client;
  const [home, away] = client.overview.get().hosts.map((host) => host.environmentId);
  fake.play(STEP_MS);
  if (demo === "slow") {
    fake.latency(2_500);
    setTimeout(fake.goLive, 2_500);
  }
  if (demo === "cached") setTimeout(fake.goLive, 3_000);
  if (demo === "failing")
    for (const action of ["settle", "snooze", "send", "decide", "answer", "rename", "startThread"])
      fake.failNext(action, "homelab-dev answered with an error. Nothing was changed.", 2);
  if (demo === "offline" && home) setTimeout(() => fake.disconnect(home), 1_500);
  if (demo === "refused" && home) fake.revoke(home);
  if (demo === "none") for (const id of [home, away]) if (id) void client.forget(id);
  const project = client.overview.get().projects[0];
  if (demo === "many" && project)
    for (let index = 0; index < MANY; index += 1)
      void client.startThread({
        environmentId: project.environmentId,
        projectId: project.id,
        text: `${TITLES[index % TITLES.length]!} ${index + 1}`,
        model: null,
        workspace: { kind: "project" },
      });
  const started = Date.now();
  return {
    client,
    clock: {
      now: () => FAKE_NOW + Date.now() - started,
      later: (milliseconds, run) => {
        const timer = setTimeout(run, milliseconds);
        return () => clearTimeout(timer);
      },
    },
  };
}
