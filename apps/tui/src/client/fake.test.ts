import { expect, it } from "@effect/vitest";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { createFakeClient, type FakeClient } from "./fake.ts";
import { threadControls } from "./view.ts";
import { FakeThread } from "./fake-thread.ts";
import { fakeEntries } from "./fake-data.ts";

const open = (client: FakeClient, title: string) =>
  client.open(client.overview.get().threads.find((row) => row.title.startsWith(title))!.ref);

it("keeps rows and entries that did not change", async () => {
  const client = createFakeClient();
  const before = client.overview.get().threads;
  const handle = open(client, "Watch the restore");
  const { entries } = handle.get();
  client.fake.step();
  await handle.send("Also list the snapshots.", "queue");
  const rows = client.overview.get().threads;
  expect(rows.filter((row) => !before.includes(row)).map((row) => row.title)).toEqual([
    "Watch the restore run",
  ]);
  expect(handle.get().entries[0]).toBe(entries[0]);
  expect(
    handle.get().entries.flatMap((entry) => (entry.kind === "queued" ? [entry.text] : [])),
  ).toContain("Also list the snapshots.");
});

it("offers only a refusal until the details of an approval are there", () => {
  const thread: FakeThread = fakeEntries().find((entry) => entry.row.status === "approval")!.thread;
  const { projection } = thread;
  const [complete] = threadControls(projection).requests;
  const [early] = threadControls({
    ...projection,
    turnItems: projection.turnItems.filter((item) => item.type !== "approval_request"),
  }).requests;
  expect(complete).toMatchObject({ kind: "approval", loading: false });
  expect(early).toMatchObject({ kind: "approval", loading: true, detail: null });
  const ids = (request: typeof early) =>
    request?.kind === "approval" ? request.decisions.map((decision) => decision.id) : [];
  expect(ids(complete)).toContain("accept");
  expect(ids(early)).toEqual(["decline"]);
});

it("declines only the approvals that were shown", async () => {
  const handle = open(createFakeClient(), "Add keyboard control");
  const shown = handle.get().requests.map((request) => request.id);
  expect(await handle.redirect("Use F1 instead.", [])).toMatchObject({ ok: false });
  expect(handle.get().requests).toHaveLength(1);
  expect(
    await handle.redirect("Use F1 instead.", shown satisfies Array<RuntimeRequestId>),
  ).toMatchObject({ ok: true });
  expect(handle.get().requests).toHaveLength(0);
});

it("leaves a result unread that arrived after the last drawn state", () => {
  const client = createFakeClient();
  const handle = open(client, "Golden score");
  const row = () => client.overview.get().threads.find((entry) => entry.ref === handle.get().ref);
  handle.seen(handle.get().upTo - 1);
  expect(row()?.unread).toBe(true);
  handle.seen(handle.get().upTo);
  expect(row()?.unread).toBe(false);
});

it("lets a guest's message through only when the person sends it, and ends the older link", async () => {
  const client = createFakeClient();
  const thread = open(client, "Add keyboard control");
  const { ref } = thread.get();
  const first = await client.shareThread(ref);
  const second = await client.shareThread(ref);
  expect(first.ok && second.ok && first.url !== second.url).toBe(true);
  expect((await client.sharedThreads()).shares).toHaveLength(1);
  client.fake.guestWrites(ref, "Ada", "What about penalties?");
  expect(await client.canShare(ref)).toMatchObject({ missing: "waiting messages" });
  const asked = thread.get().guests![0]!;
  expect(asked).toMatchObject({ name: "Ada", text: "What about penalties?" });
  const before = JSON.stringify(thread.get().entries);
  expect(before).not.toContain("What about penalties?");
  expect((await thread.sendGuest(asked.id)).ok).toBe(true);
  expect(thread.get().guests).toEqual([]);
  expect((await thread.dismissGuest(asked.id)).ok).toBe(false);
  await client.stopSharing(ref, thread.get().share!.id);
  expect(thread.get().share).toBeNull();
});
