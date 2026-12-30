/** What an agent asks for and how a turn goes on. Needs the provider of `scripts/replay/add`. */
// oxlint-disable effecttsgo/node-builtin-import -- a plain script
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { messages, ofKind, report, until } from "./probe-tools.ts";
import type { T3Client, ThreadHandle } from "./types.ts";

const said = (value: object) => ("message" in value ? String(value.message) : "");

async function begin(client: T3Client, model: string, text: string): Promise<ThreadHandle> {
  const project = client.overview.get().projects.find(({ scratch }) => !scratch)!;
  const started = await client.startThread({
    environmentId: project.environmentId,
    projectId: project.id,
    text,
    model: { instanceId: ProviderInstanceId.make("tuiReplay"), model },
    workspace: { kind: "project" },
  });
  if (!started.ok) throw new Error(started.message);
  return client.open(started.ref);
}

/** Every file below a folder that holds the text. */
function filesWith(folder: string, text: string): ReadonlyArray<string> {
  return NodeFS.readdirSync(folder, { recursive: true, withFileTypes: true }).flatMap((entry) => {
    const path = NodePath.join(entry.parentPath, entry.name);
    return entry.isFile() && NodeFS.readFileSync(path).includes(text) ? [path] : [];
  });
}

async function secrets(client: T3Client) {
  const SECRET = "hunter2-nicht-weitersagen";
  const thread = await begin(client, "secret", "Read the disk health.");
  const asked = () => {
    const [request] = thread.get().requests;
    return request?.kind === "secret" ? request : null;
  };
  report("a secret is asked for", await until(thread, () => asked() !== null), asked());
  const first = asked();
  if (first === null) return thread.close();
  const empty = await thread.answerSecret(first.id, { "": "  " });
  report("nothing is not an answer", !empty.ok, said(empty));
  const given = await thread.answerSecret(first.id, { "": SECRET });
  report("answer it", given.ok && (await until(thread, (value) => !value.running)), said(given));
  const late = await thread.answerSecret(first.id, { "": SECRET });
  report("only once", !late.ok && !late.message.includes(SECRET), said(late));
  report(
    "the conversation says how it ended",
    ofKind(thread.get(), "notice").some(({ text }) => text.startsWith(first.label)) &&
      !JSON.stringify(thread.get()).includes(SECRET),
    ofKind(thread.get(), "notice").map(({ text }) => text),
  );
  await thread.send("And the registry.", "send");
  report(
    "several values at once",
    await until(thread, () => asked()?.fields.length === 2),
    asked(),
  );
  const second = asked();
  if (second) {
    const half = await thread.answerSecret(second.id, { user: "mira" });
    report("all of them are needed", !half.ok, said(half));
    const no = await thread.declineSecret(second.id);
    report("decline", no.ok && (await until(thread, (value) => !value.running)), said(no));
  }
  thread.close();
  const folder = process.argv[2]!;
  const kept = filesWith(folder, SECRET);
  report("nothing of it is on this disk", kept.length === 0, kept);
}

async function turns(client: T3Client) {
  const thread = await begin(client, "failing", "Look at the backup.");
  await thread.draft.attach({ name: "log.txt", bytes: new TextEncoder().encode("Ende\n") });
  report(
    "a turn fails",
    await until(thread, ({ canRetryTurn }) => canRetryTurn, 30_000),
    thread.get().canRetryTurn,
  );
  thread.draft.set("half a thought");
  const again = await thread.retryTurn();
  report(
    "try it again",
    again.ok &&
      (await until(
        thread,
        (value) => !value.running && messages(value, "Look at the backup.") === 2,
      )),
    said(again),
  );
  report(
    "the draft stays",
    thread.draft.get() === "half a thought" &&
      thread.draft.attachments.get().length === 1 &&
      !thread.get().canRetryTurn,
  );
  for (const { id } of thread.draft.attachments.get()) thread.draft.detach(id);
  thread.draft.set("");
  thread.close();

  const plan = await begin(client, "plan", "Plan the move.");
  await until(plan, (value) => !value.running && ofKind(value, "plan").length > 0, 30_000);
  report(
    "a plan is finished with its turn",
    ofKind(plan.get(), "plan")[0]?.live === false,
    ofKind(plan.get(), "plan")[0],
  );
  plan.close();

  const next = await begin(client, "suggestions", "Finish the keys.");
  report(
    "a next message is offered",
    await until(next, ({ suggestedPrompt }) => suggestedPrompt !== null, 30_000),
    next.get().suggestedPrompt,
  );
  next.dismissSuggestedPrompt();
  report(
    "until it is dismissed",
    await until(next, ({ suggestedPrompt }) => suggestedPrompt === null, 3_000),
  );
  next.close();
}

export const asks = { secrets, turns };
