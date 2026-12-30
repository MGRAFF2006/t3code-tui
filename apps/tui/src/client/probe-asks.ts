/** What an agent asks for and how a turn goes on. Needs the provider of `scripts/replay/add`. */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- a plain script
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { fakePicture } from "./areas/attachments/fake.ts";
import { readReferences } from "./areas/suggest/references.ts";
import { messages, ofKind, report, start, pause, until } from "./probe-tools.ts";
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

async function box(client: T3Client) {
  const project = client.overview.get().projects.find(({ scratch }) => !scratch)!;
  const { environmentId } = project;
  const thread = await begin(client, "suggestions", "Zeig die Größe.");
  await until(thread, (value) => !value.running && !value.loading);
  const suggester = client.suggest({
    environmentId,
    projectId: project.id,
    model: { instanceId: ProviderInstanceId.make("tuiReplay"), model: "plan" },
  });
  const offered = async (text: string, kind: string) => {
    suggester.update(text, text.length);
    await until(
      suggester,
      (value) =>
        value.text === text && !value.pending && value.items.some((item) => item.kind === kind),
      6_000,
    );
    return suggester.get().items.find((item) => item.kind === kind);
  };
  const named = await offered("@Zeig", "thread");
  const model = await offered("@Replay", "model");
  const place = await offered("@judo-club", "project");
  report("threads, models and projects behind @", Boolean(named && model && place), {
    named,
    model,
    place,
  });
  suggester.close();
  const text = `Siehe ${named?.insert}und ${model?.insert}in ${place?.insert}, \`[nicht](x)\``;
  const found = readReferences(text);
  report(
    "the text can be read again",
    found.map(({ kind }) => kind).join() === "thread,model,file" &&
      found[0]!.label.startsWith("Zeig"),
    found,
  );

  thread.draft.set("für später");
  await thread.draft.attach({ name: "bild.png", bytes: fakePicture(800, 400), largest: 200 });
  const [picture] = thread.draft.attachments.get();
  report(
    "a picture made smaller",
    picture?.pixels?.width === 200 && picture.pixels.height === 100,
    picture,
  );
  const away = await client.stashDraft(thread.draft, environmentId);
  const [entry] = client.stash.get();
  report(
    "put a draft aside",
    away.ok && thread.draft.get() === "" && entry?.attachments.length === 1,
    entry,
  );
  thread.draft.set("etwas anderes");
  const busy = await client.unstash(entry!.id, thread.draft);
  report("not over what is typed", !busy.ok && client.stash.get().length === 1, said(busy));
  thread.draft.set("");
  const back = await client.unstash(entry!.id, thread.draft);
  const bytes = picture && (await client.attachmentBytes(environmentId, picture));
  report(
    "take it out again",
    back.ok &&
      thread.draft.get() === "für später" &&
      client.stash.get().length === 0 &&
      bytes?.ok === true,
    said(back),
  );
  await client.stashDraft(thread.draft, environmentId);
  const dropped = await client.dropStash(client.stash.get()[0]!.id);
  report("or throw it away", dropped.ok && client.stash.get().length === 0);
  thread.close();

  const asking = await start(client, "question", "Ask me.");
  await until(asking, (value) => value.requests[0]?.kind === "question", 20_000);
  const [request] = asking.get().requests;
  if (request?.kind !== "question") return report("a question", false);
  const [question] = request.questions;
  const files = asking.answerBox(request.id, question!.id);
  await files.attach({ name: "grund.txt", bytes: new TextEncoder().encode("weil") });
  const answered = await asking.answer(request.id, {
    [question!.id]: {
      selected: [question!.options[0]!.value],
      text: "",
      attachments: files.attachments.get(),
    },
  });
  report(
    "an answer takes files",
    answered.ok && files.attachments.get().length === 0,
    said(answered),
  );
  await asking.interrupt();
  asking.close();
}

async function defaults(client: T3Client) {
  const { environmentId, id } = client.overview.get().projects.find(({ scratch }) => !scratch)!;
  const what = client.newThreadDefaults(environmentId, id);
  report("what a new thread gets", await until(what, (value) => value !== null), what.get());
  const careful = await client.startThread({
    environmentId,
    projectId: id,
    text: "Carefully.",
    model: { instanceId: ProviderInstanceId.make("tuiReplay"), model: "suggestions" },
    workspace: { kind: "project" },
    runtimeMode: "approval-required",
  });
  if (!careful.ok) return report("start supervised", false, careful.message);
  const thread = client.open(careful.ref);
  await until(thread, (value) => !value.loading);
  report(
    "start supervised",
    thread.get().settings.runtimeMode === "approval-required",
    thread.get().settings,
  );
  thread.close();
  const wrong = await client.startThread({
    environmentId,
    projectId: id,
    text: "Never.",
    model: null,
    workspace: { kind: "project" },
    runtimeMode: "supervised" as never,
  });
  report("an unknown access never starts", !wrong.ok, said(wrong));
}

async function undo(client: T3Client) {
  const thread = await begin(client, "suggestions", "Undo me.");
  await until(thread, (value) => !value.running && !value.loading);
  const { ref } = thread.get();
  const row = () =>
    client.overview.get().threads.find(({ ref: { threadId } }) => threadId === ref.threadId);
  await until(client.overview, () => row()?.status === "ready");
  const wake = Date.now() + 3_600_000;
  await client.snooze(ref, wake);
  await until(client.overview, () => row()?.shelf === "snoozed");
  const settled = await client.settle(ref, true);
  report(
    "settle a snoozed thread",
    settled.ok && (await until(client.overview, () => row()?.shelf !== "snoozed")),
    said(settled),
  );
  const back = await client.undoSettle(ref);
  report(
    "undo puts it back to sleep",
    back.ok &&
      (await until(
        client.overview,
        () => row()?.shelf === "snoozed" && Math.abs((row()?.snoozedUntil ?? 0) - wake) < 1_000,
      )),
    back.ok ? row() : back,
  );
  const twice = await client.undoSettle(ref);
  report("only once", !twice.ok, said(twice));
  const first = ofKind(thread.get(), "message")[0];
  thread.close();
  const opened = client.open(ref);
  const shown = first && (await opened.reveal(first.id));
  report("a message can be shown while the thread still loads", shown?.ok === true, shown);
  opened.close();
}

/** A subagent that waits is known to its parent, and a plan carried out in the same thread ends Plan mode. */
async function children(client: T3Client) {
  const project = client.overview.get().projects.find(({ scratch }) => !scratch)!;
  const begin = async (model: string, text: string) => {
    const started = await client.startThread({
      environmentId: project.environmentId,
      projectId: project.id,
      text,
      model: { instanceId: ProviderInstanceId.make("tuiReplay"), model },
      workspace: { kind: "project" },
      runtimeMode: "approval-required",
    });
    if (!started.ok) throw new Error(started.message);
    return client.open(started.ref);
  };
  const parent = await begin("agents", "Two of you, please.");
  // Starting agents may need a yes of its own.
  const yes = parent.subscribe(() => {
    for (const request of parent.get().requests)
      if (request.kind === "approval") void parent.decide(request.id, "accept");
  });
  report(
    "the parent knows which child asks",
    await until(parent, ({ childRequests }) => childRequests.length > 0, 60_000),
    parent.get().childRequests,
  );
  yes();
  const asks = parent.get().childRequests[0];
  if (asks) {
    const agents = client.agents(parent.get().ref);
    const row = () =>
      agents.get().agents.find(({ thread }) => thread?.threadId === asks.ref.threadId);
    report(
      "the list of agents says so too",
      await until(agents, () => row()?.state === "waiting"),
      row(),
    );
    agents.close();
    const begun = performance.now();
    const child = client.open(asks.ref);
    const there = await until(child, ({ requests }) => requests.length > 0, 10_000);
    report("its request is there at once", there && performance.now() - begun < 500, {
      ms: Math.round(performance.now() - begun),
      kind: child.get().requests[0]?.kind,
      said: asks.kind,
    });
    while (child.get().requests[0]?.kind === "approval") {
      const { id } = child.get().requests[0]!;
      await child.decide(id, "accept");
      await until(child, ({ requests }) => requests[0]?.id !== id);
      await pause(800);
    }
    report(
      "answered, the parent knows",
      await until(
        parent,
        ({ childRequests }) => childRequests.every(({ kind }) => kind !== "approval"),
        20_000,
      ),
      parent.get().childRequests,
    );
    child.close();
  }
  await parent.interrupt();
  parent.close();

  const planning = await begin("plan", "Make a plan.");
  await until(
    planning,
    ({ running, entries }) => !running && entries.some(({ kind }) => kind === "plan"),
    40_000,
  );
  const mode = await planning.setInteractionMode("plan");
  report(
    "in Plan mode",
    mode.ok && (await until(planning, ({ settings }) => settings.interactionMode === "plan")),
  );
  const plan = planning.get().entries.find((entry) => entry.kind === "plan");
  if (plan?.kind === "plan") {
    const done = await planning.implementPlan(plan.planId, "here");
    report("carried out in the same thread", done.ok, done);
    report(
      "which leaves Plan mode",
      await until(planning, ({ settings }) => settings.interactionMode === "default"),
    );
    await until(planning, ({ running }) => !running, 40_000);
    await pause(1_000);
    report("and stays out of it", planning.get().settings.interactionMode === "default");
  } else
    report(
      "a plan",
      false,
      planning.get().entries.map(({ kind }) => kind),
    );
  planning.close();
}

export const asks = {
  children,
  undo,
  defaults,
  box,
  secrets,
  turns,
};
