/** What a conversation shows when one looks closer: texts of calls, answers to approvals, pictures and uploads. */
import type { Entry } from "./types.ts";
import { fakePicture } from "./areas/attachments/fake.ts";
import { ofKind, pause, report, start, until, waitingForApproval } from "./probe-tools.ts";
import type { T3Client, ThreadHandle } from "./types.ts";

const equal = (left: Uint8Array, right: Uint8Array) => Buffer.from(left).equals(Buffer.from(right));

/** Every fold open, so that each call has its line. */
async function unfold(thread: ThreadHandle) {
  const closed = () => thread.get().entries.filter((entry) => "open" in entry && !entry.open);
  for (let round = 0; round < 4 && closed().length > 0; round += 1) {
    for (const { key } of closed()) thread.toggle(key);
    await pause(500);
  }
}

async function texts(client: T3Client) {
  const approving = await waitingForApproval(client);
  const [request] = approving.get().requests;
  const decided = await approving.decide(request!.id, "accept");
  report("approve", decided.ok, decided);
  await until(approving, (value) => !value.running);
  await unfold(approving);
  const notices = () => ofKind(approving.get(), "notice").map(({ text }) => text);
  report(
    "an approval says how it was answered",
    await until(approving, () => notices().some((text) => text.startsWith("Approved: ")), 5_000),
    notices(),
  );
  approving.close();

  const thread = await start(client, "showcase", "Show everything.");
  await until(thread, (value) => !value.loading && !value.running && value.entries.length > 1);
  await unfold(thread);
  await until(
    thread,
    (value) => ofKind(value, "tool").some(({ action }) => action === "edit"),
    5_000,
  );
  const entries = thread.get().entries;
  const tools = ofKind(thread.get(), "tool");
  report(
    "calls by line",
    tools.length > 2,
    tools.map(({ action, label }) => `${action}: ${label}`),
  );
  const show = async (entry: Entry | undefined) =>
    entry ? ((await thread.detail(entry.key)) ?? "") : "";
  const edit = await show(tools.find(({ action }) => action === "edit"));
  report("an edit is a patch", edit.includes("@@") && /^[-+][^-+]/mu.test(edit), edit);
  const all = await Promise.all(entries.map(show));
  report("nothing is raw JSON", !all.some((text) => text.includes('"sourceItemId"')));
  thread.close();

  const asking = await start(client, "question", "Ask me.");
  await until(asking, (value) => value.requests.some(({ kind }) => kind !== "approval"));
  await unfold(asking);
  const asked = await Promise.all(
    asking.get().entries.map(async ({ key }) => (await asking.detail(key)) ?? ""),
  );
  report(
    "a question reads as one",
    asked.some((text) => text.includes("\n- ")) &&
      !asked.some((text) => text.includes('"questions"')),
    asked,
  );
  await asking.interrupt();
  asking.close();

  const project = client.overview.get().projects[0]!;
  const busy = await client.startThread({
    environmentId: project.environmentId,
    projectId: project.id,
    text: "Use agents.",
    model: { instanceId: "devReplayV2", model: "subagents" } as never,
    workspace: { kind: "project" },
  });
  if (!busy.ok) return report("a thread with agents", false, busy.message);
  const boss = client.open(busy.ref);
  await until(boss, (value) => !value.loading && !value.running && value.entries.length > 1);
  await unfold(boss);
  const agent = ofKind(boss.get(), "subagent")[0];
  const told = agent ? await boss.detail(agent.key) : null;
  report("a subagent shows its task and result", told?.startsWith("Task\n") === true, told ?? "");
  boss.close();
}

async function uploads(client: T3Client) {
  const thread = await start(client, "multi-turn", "Pictures.");
  await until(thread, (value) => !value.loading && !value.running && value.entries.length > 1);
  const { environmentId } = thread.get().ref;
  const seen: Array<string> = [];
  const stop = thread.draft.uploads.subscribe(() => {
    for (const upload of Object.values(thread.draft.uploads.get()))
      seen.push(upload.state === "uploading" ? `${upload.percent} %` : upload.state);
  });
  // Bytes behind the end of a PNG belong to nobody, so the picture stays valid at any size.
  const picture = new Uint8Array(8 * 1024 * 1024);
  picture.set(fakePicture());
  await thread.draft.attach({ name: "Größe.png", bytes: picture });
  const [file] = thread.draft.attachments.get();
  if (!file) return report("attach", false);
  const up = await until(thread.draft.uploads, (states) => states[file.id]?.state === "uploaded");
  report("a file goes up when it is added", up, [...new Set(seen)]);
  const before = await client.attachmentBytes(environmentId, file);
  report("its bytes, still a draft", before.ok && equal(before.bytes, picture));
  await thread.draft.attach({ name: "weg.txt", bytes: new TextEncoder().encode("weg") });
  const extra = thread.draft.attachments.get()[1]!;
  await until(thread.draft.uploads, (states) => states[extra.id]?.state === "uploaded");
  thread.draft.detach(extra.id);
  report(
    "a removed one is forgotten",
    await until(thread.draft.uploads, (states) => !(extra.id in states)),
  );
  thread.draft.set("With a picture.");
  const sent = await thread.send("With a picture.", "send");
  const message = () =>
    ofKind(thread.get(), "message").find(({ text }) => text === "With a picture.")?.attachments[0];
  report("send it", sent.ok && (await until(thread, () => message() !== undefined)), sent);
  const after = message() && (await client.attachmentBytes(environmentId, message()!));
  report(
    "its bytes, once sent",
    after?.ok === true && equal(after.bytes, picture),
    after?.ok === false ? after : "",
  );
  // Sent at once: the message has to wait for the upload that has only begun.
  await until(thread, (value) => !value.running);
  thread.draft.set("At once.");
  await thread.draft.attach({ name: "zweites.png", bytes: picture });
  const quick = await thread.send("At once.", "send");
  report(
    "a message waits for its upload",
    quick.ok &&
      quick.state === "delivered" &&
      (await until(thread, (value) =>
        ofKind(value, "message").some(
          ({ text, attachments }) => text === "At once." && attachments.length === 1,
        ),
      )),
    quick,
  );
  const gone = await client.attachmentBytes(environmentId, {
    ...file,
    id: "../../config/signing-key.pem",
  });
  report("an id never leads out of the folder", !gone.ok, gone);
  stop();
  thread.close();
}

export const conversation = { texts, uploads };
