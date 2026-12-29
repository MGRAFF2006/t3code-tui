import { expect, it } from "@effect/vitest";
import { createFakeClient } from "./fake.ts";

const find = (client: ReturnType<typeof createFakeClient>, title: string) =>
  client.overview.get().threads.find((row) => row.title.startsWith(title))!;

it("keeps rows and feed entries that did not change", async () => {
  const client = createFakeClient();
  const before = client.overview.get().threads;
  const handle = client.open(find(client, "Watch the restore").ref);
  const feed = handle.get().feed;
  client.fake.step();
  await handle.send("Also list the snapshots.", "queue");
  const rows = client.overview.get().threads;
  expect(rows.filter((row) => !before.includes(row)).map((row) => row.title)).toEqual([
    "Watch the restore run",
  ]);
  expect(handle.get().feed[0]).toBe(feed[0]);
  expect(handle.get().queued.map((item) => item.text)).toContain("Also list the snapshots.");
});
