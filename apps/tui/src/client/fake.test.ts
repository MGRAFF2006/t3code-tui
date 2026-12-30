import { expect, it } from "@effect/vitest";
import { choiceRule } from "./areas/asks/choice.ts";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { createFakeClient, type FakeClient } from "./fake.ts";
import { threadControls } from "./view.ts";
import { FakeThread } from "./fake-thread.ts";
import { fakeEntries } from "./fake-data.ts";
import { soon } from "../app/testing-soon.ts";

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
  const asks = (prompt: string) =>
    threadControls({
      ...projection,
      turnItems: projection.turnItems.map((item) =>
        item.type === "approval_request" ? { ...item, prompt } : item,
      ),
    }).requests[0];
  expect(asks('mcp__scales__weigh: {"fruit":"melon"}')).toMatchObject({
    title: "Use this tool?",
    detail: 'scales: weigh\n{"fruit":"melon"}',
  });
  // Whatever is not surely a tool is shown as the command it may be.
  for (const command of ["mcp__a__b: {}; rm -rf .", "mcp__a__b && rm x"])
    expect(asks(command)).toMatchObject({ title: "Run this command?", detail: command });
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

it("sends only as many choices as the question takes", async () => {
  const client = createFakeClient();
  const handle = open(client, "Golden score");
  client.fake.ask(handle.get().ref, "two or three");
  const request = handle.get().requests.find(({ kind }) => kind === "question");
  if (request?.kind !== "question") throw new Error("Nothing was asked.");
  const [question] = request.questions;
  expect(choiceRule(question!)).toBe("Choose 2 or 3");
  const choose = (selected: ReadonlyArray<string>) =>
    handle.answer(request.id, { days: { selected, text: "" } });
  expect(await choose(["Monday"])).toEqual({ ok: false, message: "Choose 2 or 3." });
  expect(await choose(["Monday", "Friday"])).toEqual({ ok: true });
});

it("tells of a template Codex saved, and names the file it cites", async () => {
  const client = createFakeClient();
  const handle = open(client, "Golden score");
  client.fake.saveTemplate(handle.get().ref);
  const last = () => handle.get().entries.findLast(({ kind }) => kind === "message");
  // The rules for it load with the first message that needs them.
  await soon(() => expect(last()).toHaveProperty("templates"));
  expect(last()).toMatchObject({
    text: expect.stringMatching(/\[head\.md\][^]*\*\*Club letter\*\*[^]*Document template/u),
    templates: [
      {
        name: "Club letter",
        what: "Document template",
        prompt: "Create a document using this $artifact-template-club-letter about…",
      },
    ],
  });
});
