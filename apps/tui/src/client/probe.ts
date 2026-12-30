/**
 * Runs the whole core loop against a real test server and prints what happened.
 *   node src/client/probe.ts FOLDER T3_HOME RESTART_COMMAND SERVER_SOURCE
 * Only for disposable servers with the `Replay (dev)` provider: it starts threads and restarts the server.
 */
// oxlint-disable effecttsgo/global-date, effecttsgo/node-builtin-import, effecttsgo/global-console -- a plain script
import * as NodeChildProcess from "node:child_process";
import * as NodeNet from "node:net";
import * as NodePath from "node:path";
import { createClient } from "./index.ts";
import { findLocalServer, issuePairingCode } from "./local.ts";
import { areas } from "./probe-areas.ts";
import {
  at,
  failures,
  messages,
  ofKind,
  pause,
  replies,
  report,
  start,
  until,
  waitingForApproval,
} from "./probe-tools.ts";
import { conversation } from "./probe-conversation.ts";
import { places } from "./probe-places.ts";
import { care } from "./probe-care.ts";
import { later } from "./probe-schedule.ts";
import { order } from "./probe-manage.ts";
import { between } from "./probe-links.ts";
import { reach } from "./probe-ssh.ts";
import { machine } from "./probe-machine.ts";
import { asks } from "./probe-asks.ts";
import { forge } from "./probe-forge.ts";
import { work } from "./probe-work.ts";
import { startWorker } from "./worker/bridge.ts";
import type { Overview, T3Client, ThreadRef } from "./types.ts";
import { NAME } from "../name.ts";

const [, , folder = "", home = "", restart = "", serverSource = ""] = process.argv;
if (!folder || !home)
  throw new Error("usage: probe.ts FOLDER T3_HOME [RESTART_COMMAND] [SERVER_SOURCE]");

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
  const first = thread.get().entries[0];
  await pause(3_000);
  report("stream", streaming && emitted > 3, `${(emitted / 3).toFixed(1)} updates a second`);
  report("unchanged entries keep their identity", thread.get().entries[0] === first);

  report("queue", (await thread.send("Then list the snapshots.", "queue")).ok);
  await until(thread, (value) => ofKind(value, "queued").length === 1);
  const queued = ofKind(thread.get(), "queued")[0];
  report("queued message is shown", queued?.text === "Then list the snapshots.", queued);
  if (queued) {
    await thread.editQueued(queued.key, "Then list all snapshots.");
    report(
      "edit queued message",
      await until(
        thread,
        (value) => ofKind(value, "queued")[0]?.text === "Then list all snapshots.",
      ),
    );
  }
  const steered = await thread.send("Only the last day.", "steer");
  report("steer", steered.ok, steered);
  report(
    "steered message is in the thread once",
    await until(thread, (value) => messages(value, "Only the last day.") === 1),
  );
  await until(thread, (value) => value.running && ofKind(value, "queued").length === 1, 5_000);
  const stopped = await thread.interrupt();
  report("interrupt", stopped.ok && (await until(thread, (value) => !value.running)), stopped);
  await pause(500);
  const { queuePaused } = thread.get();
  const left = ofKind(thread.get(), "queued");
  const row = () =>
    client.overview.get().threads.find(({ ref }) => ref.threadId === thread.get().ref.threadId);
  report(
    "the list says that it is paused",
    await until(client.overview, () => row()?.paused === true),
    row(),
  );
  report("queue waits after a stop", queuePaused && left.length === 1, { queuePaused, left });
  report("resume queue", (await thread.resumeQueue()).ok);
  report("queued message runs", await until(thread, (value) => value.running));
  report("and is not paused", await until(client.overview, () => row()?.paused === false));
  const again = await thread.interrupt();
  report("stop right after the start", again.ok && (await until(thread, (v) => !v.running)), again);
  await pause(1_000);
  report("a stop with an empty queue is no pause", row()?.paused === false, row()?.status);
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
    const { requests: open, running, entries } = thread.get();
    const same = open.some((request) => request.id === asked);
    console.log(
      `${at()} info message during approval, ${delivery}:`,
      JSON.stringify({
        sent: sent.ok ? `${sent.state} as ${sent.delivery}` : sent.message,
        approval: same ? "still open" : open.length > 0 ? "closed, a new one asks" : "closed",
        queued: ofKind(thread.get(), "queued").length,
        running,
        entries: entries
          .slice(-5)
          .map((entry) =>
            entry.kind === "message"
              ? `${entry.from}: ${entry.text.slice(0, 50)}`
              : "label" in entry
                ? entry.label
                : entry.kind,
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

/** The worker dies twice. Once it comes back by itself, with everything that was open. */
async function workerDeath() {
  let kill = () => {};
  const client = createClient({
    folder: NodePath.join(folder, "death"),
    t3Home: home,
    startWorker: (...input) => {
      const port = startWorker(...input);
      kill = port.stop;
      return port;
    },
  });
  await signIn(client);
  const thread = await start(client, "bench-stream", "Outlive the worker.");
  await until(thread, (value) => replies(value).some((reply) => reply.streaming));
  thread.draft.set("half a thought");
  kill();
  const asked = await thread.interrupt();
  report("a call on the way is answered", !asked.ok, asked);
  report(
    "the person is told",
    await until(client.overview, ({ problem }) => problem !== null, 2_000),
    client.overview.get().problem,
  );
  const back = performance.now();
  const alive = await until(
    thread,
    (value) => value.freshness === "live" && replies(value).some((reply) => reply.streaming),
  );
  report("what was open goes on", alive, `after ${Math.round(performance.now() - back)} ms`);
  report("the draft stayed", thread.draft.get() === "half a thought");
  report("actions work again", (await thread.interrupt()).ok);
  report(
    "the sentence leaves again",
    await until(client.overview, (value) => value.problem === null, 10_000),
  );
  kill();
  report(
    "a second death is final and said",
    await until(client.overview, (value) => value.problem?.includes("twice") === true),
    client.overview.get().problem,
  );
  report("and still readable", thread.get().entries.length > 0, await thread.interrupt());
  await client.close();
}

async function organizing(client: T3Client) {
  const thread = await start(client, "bench-heavy", "Refactor the rules.");
  await until(thread, (value) => !value.loading && !value.running && value.entries.length > 2);
  const fold = ofKind(thread.get(), "fold")[0];
  if (fold) thread.toggle(fold.key);
  await until(thread, (value) => ofKind(value, "work").length > 0, 5_000);
  const work = ofKind(thread.get(), "work")[0];
  report("a closed group knows its times", work?.endedAt != null, work);
  if (work) thread.toggle(work.key);
  await until(thread, (value) => ofKind(value, "tool").length > 0, 5_000);
  const call = ofKind(thread.get(), "tool").find((entry) => entry.more);
  const detail = call ? await thread.detail(call.key) : null;
  report("full text of a call", detail !== null, `${call?.label}: ${detail?.slice(0, 80)}`);
  const keys = thread.get().entries.map((entry) => entry.key);
  report("keys are unique", new Set(keys).size === keys.length, `${keys.length} entries`);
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
  await client.markRead(ref);
  await becomes("mark read without opening", () => row()?.unread === false);
  const choices = await client.snoozeChoices(ref.environmentId);
  report(
    "snooze choices from T3's settings",
    choices.length > 2,
    choices.map(({ label, when }) => `${label} ${when}`),
  );
  report(
    "a row knows its project and model",
    row()?.projectId !== undefined && row()?.modelLabel !== "",
    row()?.modelLabel,
  );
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
    return all.filter((session) => session.client?.label === NAME);
  };
  return {
    count: () => mine().length,
    /** One session, or with none named every terminal client's. */
    revoke: (sessionId?: string) => {
      if (sessionId !== undefined) return void cli("revoke", sessionId);
      for (const session of mine()) cli("revoke", session.sessionId);
    },
  };
}

/** Access is withdrawn again and again while the person presses retry. */
async function withdrawn(client: T3Client) {
  if (!serverSource) return;
  const server = sessions();
  const host = () => client.overview.get().hosts[0]!;
  const seen = new Set<string>();
  const stop = client.overview.subscribe(() => {
    const { phase, signIn, problem } = host();
    seen.add(`${phase}${signIn ? ", sign in" : ""}: ${problem}`);
  });
  const list = client.machines();
  const stopList = list.subscribe(() => {
    const [machine] = list.get().machines;
    if (machine) seen.add(`machine ${machine.phase}: ${machine.problem}`);
  });
  const { environmentId } = host();
  for (let round = 0; round < 3; round += 1) {
    const settings = client.settings(environmentId);
    const thread = client.open(client.overview.get().threads[0]!.ref);
    const who = client.access(environmentId);
    await until(who, ({ sessions: all }) => all.some(({ current }) => current), 8_000);
    const own = who.get().sessions.find(({ current }) => current)?.id;
    who.close();
    if (own === undefined) return report("its own session", false, who.get());
    server.revoke(own);
    for (let press = 0; press < 25; press += 1) {
      client.retry(environmentId);
      if (press % 5 === 0) {
        const said = await client.rename(thread.get().ref, "Renamed");
        seen.add(`rename: ${JSON.stringify(said)}`);
        const set = await settings.set("keepAwakeWhileAgentsWork", true);
        seen.add(`settings: ${JSON.stringify(set)}`);
      }
      await pause(60);
    }
    await until(client.overview, () => host().signIn, 8_000);
    settings.close();
    thread.close();
    report(`round ${round + 1}`, (await client.signInLocal()).ok, host());
  }
  stop();
  stopList();
  list.close();
  report("nothing died", client.overview.get().problem === null, [...seen]);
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
  const during: Array<Overview["hosts"][number]> = [];
  const stop = client.overview.subscribe(() => {
    const [host] = client.overview.get().hosts;
    if (host && host.phase !== "connected") during.push(host);
  });
  NodeChildProcess.execSync(restart, { stdio: "ignore" });
  await until(client.overview, (value) => value.hosts[0]?.phase !== "connected");
  report("restart is noticed", true, client.overview.get().hosts[0]);
  report("content stays readable", thread.get().entries.length > 0, thread.get().freshness);
  const back = await until(
    client.overview,
    (value) => value.hosts[0]?.phase === "connected",
    60_000,
  );
  stop();
  report(
    "retry and last contact are known",
    during.some((host) => host.retryAt !== null) && during.at(-1)?.lastContact != null,
    during.at(-1),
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
  await until(thread, (value) => !value.loading && !value.running && value.entries.length > 1);
  const ref: ThreadRef = thread.get().ref;

  proxy.set("no-answers");
  const sending = thread.send("Sent into the void.", "send");
  await pause(400);
  proxy.set("refuse");
  const lost = await sending;
  report("a lost answer reads as waiting", lost.ok && lost.state === "waiting", lost);
  report(
    "it shows as unconfirmed",
    ofKind(thread.get(), "unconfirmed").length === 1,
    ofKind(thread.get(), "unconfirmed"),
  );
  const offline = await thread.send("Written offline.", "send");
  report("a message written offline waits", offline.ok && offline.state === "waiting", offline);
  proxy.set("pass");
  await until(
    thread,
    (value) => ofKind(value, "unconfirmed").length === 0 && !value.running,
    60_000,
  );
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
    (value) => value.freshness === "live" && ofKind(value, "unconfirmed").length === 0,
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
const parts = {
  basics,
  requests,
  organizing,
  messageDuringApproval,
  withdrawn,
  access,
  restarts,
  lostSends,
  workerDeath,
  ...areas,
  ...work,
  ...forge,
  ...asks,
  ...machine,
  ...reach,
  ...between,
  ...order,
  ...later,
  ...care,
  ...places,
  ...conversation,
};
const only = process.env.PROBE_ONLY?.split(",");
try {
  await signIn(client);
  for (const [name, part] of Object.entries(parts))
    if (only === undefined || only.includes(name)) await part(client);
} catch (error) {
  report("probe stopped", false, error instanceof Error ? error.message : String(error));
}
await client.close();
console.log(failures() === 0 ? "all good" : `${failures()} failed`);
process.exit(failures() === 0 ? 0 : 1);
