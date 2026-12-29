/**
 * Runs the whole core loop against a real test server and prints what happened.
 *   node src/client/probe.ts FOLDER T3_HOME RESTART_COMMAND SERVER_SOURCE
 * Only for disposable servers with the `Replay (dev)` provider: it starts threads and restarts the server.
 */
// oxlint-disable effecttsgo/global-date, effecttsgo/node-builtin-import, effecttsgo/global-timers, effecttsgo/global-console -- a plain script
import * as NodeChildProcess from "node:child_process";
import * as NodeNet from "node:net";
import * as NodePath from "node:path";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { createClient } from "./index.ts";
import { findLocalServer, issuePairingCode } from "./local.ts";
import type { OpenThread, Overview, Signal, T3Client, ThreadHandle, ThreadRef } from "./types.ts";

const [, , folder = "", home = "", restart = "", serverSource = ""] = process.argv;
if (!folder || !home)
  throw new Error("usage: probe.ts FOLDER T3_HOME [RESTART_COMMAND] [SERVER_SOURCE]");

const startedAt = performance.now();
const at = () => `${((performance.now() - startedAt) / 1000).toFixed(1)}s`.padStart(6);
let failed = 0;
const report = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) failed += 1;
  console.log(
    `${at()} ${ok ? "ok  " : "FAIL"} ${name}`,
    typeof detail === "string" ? detail : JSON.stringify(detail),
  );
};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function until<A>(source: Signal<A>, wanted: (value: A) => boolean, ms = 20_000): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (value: boolean) => {
      clearTimeout(limit);
      stop();
      resolve(value);
    };
    const limit = setTimeout(() => finish(false), ms);
    const stop = source.subscribe(() => {
      if (wanted(source.get())) finish(true);
    });
    if (wanted(source.get())) finish(true);
  });
}

const messages = (thread: OpenThread, text: string) =>
  thread.feed.filter((entry) => entry.type === "message" && entry.message.text === text).length;
const replies = (thread: OpenThread) =>
  thread.feed.flatMap((entry) =>
    entry.type === "message" && entry.message.role === "assistant" ? [entry.message] : [],
  );
const replay = (model: string) => ({ instanceId: ProviderInstanceId.make("devReplay"), model });

async function start(client: T3Client, model: string, text: string): Promise<ThreadHandle> {
  const project = client.overview.get().projects[0]!;
  const started = await client.startThread({
    environmentId: project.environmentId,
    projectId: project.id,
    text,
    model: replay(model),
    workspace: { kind: "project" },
  });
  if (!started.ok) throw new Error(started.message);
  return client.open(started.ref);
}

/** A thread that asks before it acts, stopped at its first approval. */
async function waitingForApproval(client: T3Client): Promise<ThreadHandle> {
  const thread = await start(client, "multi-turn", "Prepare the approval.");
  await until(thread, (value) => !value.loading && !value.running && value.feed.length > 1);
  await thread.setRuntimeMode("approval-required");
  await thread.setModel(replay("approval"));
  await until(thread, (value) => value.settings.runtimeMode === "approval-required");
  await thread.send("Write the file.", "send");
  await until(thread, (value) => value.requests.length > 0);
  return thread;
}

/** Forwards to the server and can lose the connection at the worst moment. */
async function lossyProxy(target: URL) {
  let mode: "pass" | "no-answers" | "refuse" = "pass";
  const open = new Set<NodeNet.Socket>();
  const server = NodeNet.createServer((client) => {
    if (mode === "refuse") return void client.destroy();
    const upstream = NodeNet.connect(Number(target.port), target.hostname);
    for (const socket of [client, upstream]) {
      open.add(socket);
      socket.on("error", () => socket.destroy());
      socket.on("close", () => {
        open.delete(socket);
        client.destroy();
        upstream.destroy();
      });
    }
    client.on("data", (data) => upstream.write(data));
    upstream.on("data", (data) => {
      if (mode === "pass") client.write(data);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as NodeNet.AddressInfo;
  const drop = () => {
    for (const socket of open) socket.destroy();
  };
  return {
    origin: `http://127.0.0.1:${port}`,
    set: (next: typeof mode) => {
      mode = next;
      if (next === "refuse") drop();
    },
    close: () => {
      drop();
      server.close();
    },
  };
}

async function signIn(client: T3Client) {
  const signedIn = await client.connectLocal();
  report("connect without a pasted link", signedIn.ok, signedIn);
  await until(client.overview, (value) => value.freshness === "live");
  const { threads, projects } = client.overview.get();
  report("list", threads.length > 0, `${threads.length} threads, ${projects.length} projects`);
}

async function basics(client: T3Client) {
  let emitted = 0;
  const thread = await start(client, "bench-stream", "Watch the restore.");
  const stop = thread.subscribe(() => (emitted += 1));
  const streaming = await until(thread, (value) => replies(value).some((reply) => reply.streaming));
  emitted = 0;
  const first = thread.get().feed[0];
  await pause(3_000);
  report("stream", streaming && emitted > 3, `${(emitted / 3).toFixed(1)} updates a second`);
  report("unchanged entries keep their identity", thread.get().feed[0] === first);

  report("queue", (await thread.send("Then list the snapshots.", "queue")).ok);
  await until(thread, (value) => value.queued.length === 1);
  const queued = thread.get().queued[0];
  report("queued message is shown", queued?.text === "Then list the snapshots.", queued);
  if (queued) {
    await thread.editQueued(queued.id, "Then list all snapshots.");
    report(
      "edit queued message",
      await until(thread, (value) => value.queued[0]?.text === "Then list all snapshots."),
    );
  }
  const steered = await thread.send("Only the last day.", "steer");
  report("steer", steered.ok, steered);
  report(
    "steered message is in the thread once",
    await until(thread, (value) => messages(value, "Only the last day.") === 1),
  );
  await until(thread, (value) => value.running && value.queued.length === 1, 5_000);
  const stopped = await thread.interrupt();
  report("interrupt", stopped.ok && (await until(thread, (value) => !value.running)), stopped);
  await pause(500);
  const { queuePaused, queued: left } = thread.get();
  report("queue waits after a stop", queuePaused && left.length === 1, { queuePaused, left });
  report("resume queue", (await thread.resumeQueue()).ok);
  report("queued message runs", await until(thread, (value) => value.running));
  const again = await thread.interrupt();
  report("stop right after the start", again.ok && (await until(thread, (v) => !v.running)), again);
  stop();
  thread.close();
}

async function requests(client: T3Client) {
  const approving = await waitingForApproval(client);
  const approval = approving.get().requests[0];
  report("approval arrives", approval?.kind === "approval", approval);
  if (approval) {
    const decided = await approving.decide(approval.id, "accept");
    report(
      "approve",
      decided.ok && (await until(approving, (v) => v.requests.length === 0)),
      decided,
    );
  }
  await until(approving, (value) => !value.running);
  approving.close();

  const asking = await start(client, "question", "Build the calendar.");
  await until(asking, (value) => value.requests.length > 0);
  const question = asking.get().requests[0];
  report("question arrives", question?.kind === "question", question);
  if (question?.kind === "question") {
    const empty = await asking.answer(question.id, {});
    report("an empty answer is refused", !empty.ok, empty);
    const answered = await asking.answer(
      question.id,
      Object.fromEntries(
        question.questions.map((entry) => [
          entry.id,
          { selected: entry.options.slice(0, 1).map((option) => option.value), text: "" },
        ]),
      ),
    );
    report(
      "answer",
      answered.ok && (await until(asking, (v) => v.requests.length === 0)),
      answered,
    );
  }
  await until(asking, (value) => !value.running);

  const choice = asking.models.get().find((model) => model.selection.model === "showcase");
  const switched = choice ? await asking.setModel(choice.selection) : { ok: false };
  report(
    "change model",
    switched.ok && (await until(asking, (v) => v.settings.model.model === "showcase")),
    asking.get().settings,
  );
  report(
    "models that cannot run say why",
    asking.models.get().every((model) => model.unavailable === null || model.unavailable !== ""),
    asking.models.get().find((model) => model.unavailable !== null)?.unavailable ?? "none",
  );
  asking.close();
}

/** What the server does with a message while it waits for an approval, by delivery. */
async function messageDuringApproval(client: T3Client) {
  for (const delivery of ["queue", "steer", "restart", "redirect"] as const) {
    const thread = await waitingForApproval(client);
    const asked = thread.get().requests[0]!.id;
    const text = `Do it differently (${delivery}).`;
    const sent =
      delivery === "redirect"
        ? await thread.redirect(text, [asked])
        : await thread.send(text, delivery);
    await pause(4_000);
    const { requests: open, queued, running, feed } = thread.get();
    const same = open.some((request) => request.id === asked);
    console.log(
      `${at()} info message during approval, ${delivery}:`,
      JSON.stringify({
        sent: sent.ok ? `${sent.state} as ${sent.delivery}` : sent.message,
        approval: same ? "still open" : open.length > 0 ? "closed, a new one asks" : "closed",
        queued: queued.length,
        running,
        feed: feed
          .slice(-5)
          .map((entry) =>
            entry.type === "message"
              ? `${entry.message.role}: ${entry.message.text.slice(0, 50)}`
              : entry.type === "work-toggle"
                ? entry.summary
                : entry.type === "run-fold"
                  ? entry.label
                  : entry.type,
          ),
      }),
    );
    if (delivery === "redirect")
      report(
        "redirect closes the approval and delivers",
        sent.ok && !same && messages(thread.get(), text) === 1,
      );
    for (const request of thread.get().requests) await thread.decide(request.id, "decline");
    await thread.interrupt();
    thread.close();
  }
}

async function organizing(client: T3Client) {
  const thread = await start(client, "bench-heavy", "Refactor the rules.");
  await until(thread, (value) => !value.loading && !value.running && value.feed.length > 2);
  const fold = thread.get().feed.find((entry) => entry.type === "run-fold");
  if (fold) thread.toggleGroup(fold.id);
  const groups = () =>
    thread.get().feed.flatMap((entry) => (entry.type === "work-toggle" ? [entry] : []));
  await until(thread, () => groups().length > 0, 5_000);
  const group = groups()[0];
  report(
    "a closed group knows its times",
    group !== undefined && thread.groupTime(group.groupId) !== null,
    group && { summary: group.summary, ...thread.groupTime(group.groupId) },
  );
  if (group) thread.toggleGroup(group.groupId);
  const call = thread
    .get()
    .feed.flatMap((entry) => (entry.type === "activity-group" ? entry.activities : []))[0];
  const detail = call ? await thread.detail(call.id) : null;
  report("full text of a call", detail !== null, detail?.slice(0, 80));
  const { ref } = thread.get();
  const row = () =>
    client.overview.get().threads.find((entry) => entry.ref.threadId === ref.threadId);
  const becomes = (name: string, wanted: () => boolean) =>
    until(client.overview, wanted, 5_000).then((ok) => report(name, ok, row()?.shelf));
  thread.seen(thread.get().upTo);
  await becomes("opening clears the news", () => row()?.unread === false);
  thread.hidden();
  await client.markUnread(ref);
  await becomes("mark unread", () => row()?.unread === true);
  await client.settle(ref, true);
  await becomes("settle", () => row()?.shelf === "settled");
  await client.settle(ref, false);
  await becomes("reopen", () => row()?.shelf === "active");
  await client.snooze(ref, Date.now() + 3_000);
  await becomes("snooze", () => row()?.shelf === "snoozed");
  await until(client.overview, () => row()?.shelf === "active", 8_000);
  await becomes("wakes by itself", () => row()?.woke === true);
  await client.rename(ref, "Größe 日本 🥋");
  await becomes("rename", () => row()?.title === "Größe 日本 🥋");
  thread.close();
}

/** The owner's own command, to look at and end sessions like a person would on the server. */
function sessions() {
  const cli = (...args: Array<string>) =>
    NodeChildProcess.execFileSync(
      "node",
      ["src/bin.ts", "auth", "session", ...args, "--base-dir", home],
      {
        cwd: serverSource,
        encoding: "utf8",
      },
    );
  const mine = () => {
    const listed: unknown = JSON.parse(cli("list", "--json"));
    const all = (Array.isArray(listed) ? listed : []) as Array<{
      sessionId: string;
      client?: { label?: string };
    }>;
    return all.filter((session) => session.client?.label === "T3 Code terminal");
  };
  return {
    count: () => mine().length,
    revoke: () => {
      for (const session of mine()) cli("revoke", session.sessionId);
    },
  };
}

async function access(client: T3Client) {
  if (!serverSource) return;
  const server = sessions();
  const host = () => client.overview.get().hosts[0];
  server.revoke();
  report(
    "revoked access is shown",
    await until(client.overview, () => host()?.signIn === true),
    host(),
  );
  await pause(4_000);
  report("and not renewed silently", host()?.signIn === true && server.count() === 0);
  const again = await client.connectLocal();
  report("nor on the next start", !again.ok && server.count() === 0, again);
  report("signing in on request works", (await client.signInLocal()).ok, host());
  const { environmentId } = host()!;
  const forgotten = await client.forget(environmentId);
  report("forget ends the session on the server", forgotten.ok && server.count() === 0, forgotten);
  const removed = await client.connectLocal();
  report("a removed machine stays removed", !removed.ok, removed);
  report("until the person signs in", (await client.signInLocal()).ok);
  await until(client.overview, (value) => value.freshness === "live");
}

async function restarts(client: T3Client) {
  if (!restart) return;
  const thread = client.open(client.overview.get().threads[0]!.ref);
  await until(thread, (value) => value.freshness === "live");
  NodeChildProcess.execSync(restart, { stdio: "ignore" });
  await until(client.overview, (value) => value.hosts[0]?.phase !== "connected");
  report("restart is noticed", true, client.overview.get().hosts[0]);
  report("content stays readable", thread.get().feed.length > 0, thread.get().freshness);
  const back = await until(
    client.overview,
    (value) => value.hosts[0]?.phase === "connected",
    60_000,
  );
  report("reconnects after a server restart", back, client.overview.get().hosts[0]);
  report("thread is live again", await until(thread, (value) => value.freshness === "live"));
  thread.close();
}

async function lostSends() {
  const server = await findLocalServer(home);
  if ("ok" in server) throw new Error(server.message);
  const issued = await issuePairingCode(server);
  if (!issued.ok) throw new Error(issued.message);
  const proxy = await lossyProxy(new URL(server.origin));
  const other = NodePath.join(folder, "other");
  let client = createClient({ folder: other, t3Home: "/nonexistent" });
  const paired = await client.pair(`${proxy.origin}/pair#token=${issued.code}`);
  report("pair another machine by link", paired.ok, paired);
  await until(client.overview, (value) => value.freshness === "live");
  let thread = await start(client, "multi-turn", "First turn.");
  await until(thread, (value) => !value.loading && !value.running && value.feed.length > 1);
  const ref: ThreadRef = thread.get().ref;

  proxy.set("no-answers");
  const sending = thread.send("Sent into the void.", "send");
  await pause(400);
  proxy.set("refuse");
  const lost = await sending;
  report("a lost answer reads as waiting", lost.ok && lost.state === "waiting", lost);
  report(
    "it shows as unconfirmed",
    thread.get().unconfirmed.length === 1,
    thread.get().unconfirmed,
  );
  const offline = await thread.send("Written offline.", "send");
  report("a message written offline waits", offline.ok && offline.state === "waiting", offline);
  proxy.set("pass");
  await until(thread, (value) => value.unconfirmed.length === 0 && !value.running, 60_000);
  await pause(1_000);
  const count = (text: string) => messages(thread.get(), text);
  report("lost answer: exactly one message", count("Sent into the void.") === 1, {
    count: count("Sent into the void."),
  });
  report("offline message: exactly one", count("Written offline.") === 1);

  proxy.set("no-answers");
  void thread.send("Sent before the crash.", "send");
  await pause(400);
  thread.draft.set("half a tho");
  await pause(300);
  await client.close();
  proxy.set("pass");
  client = createClient({ folder: other, t3Home: "/nonexistent" });
  const cached: Overview = client.overview.get();
  report("list from disk before any connection", cached.threads.length > 0, cached.freshness);
  thread = client.open(ref);
  report("draft is back after the restart", thread.draft.get() === "half a tho");
  await until(
    thread,
    (value) => value.freshness === "live" && value.unconfirmed.length === 0,
    60_000,
  );
  await until(thread, (value) => messages(value, "Sent before the crash.") > 0);
  await pause(1_000);
  report(
    "closed during a send: exactly one",
    messages(thread.get(), "Sent before the crash.") === 1,
  );
  thread.close();
  await client.close();
  proxy.close();
}

const client = createClient({ folder: NodePath.join(folder, "main"), t3Home: home });
console.log(
  `${at()} info list on screen, ${client.overview.get().threads.length} threads from disk`,
);
const parts = { basics, requests, organizing, messageDuringApproval, access, restarts, lostSends };
const only = process.env.PROBE_ONLY?.split(",");
try {
  await signIn(client);
  for (const [name, part] of Object.entries(parts))
    if (only === undefined || only.includes(name)) await part(client);
} catch (error) {
  report("probe stopped", false, error instanceof Error ? error.message : String(error));
}
await client.close();
console.log(failed === 0 ? "all good" : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
