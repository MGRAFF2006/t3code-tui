/** The areas beyond the core loop, against the same test server. */
// oxlint-disable effecttsgo/node-builtin-import -- a plain script
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { messages, ofKind, pause, replay, replies, report, start, until } from "./probe-tools.ts";
import type { Result, T3Client, ThreadHandle } from "./types.ts";

const idle = (thread: ThreadHandle) =>
  until(thread, (value) => !value.loading && !value.running && replies(value).length > 0);
const problem = (result: Result | { readonly ok: boolean }) =>
  "message" in result ? String(result.message) : "";

async function older(client: T3Client) {
  const settled = () => client.overview.get().threads.filter((row) => row.shelf === "settled");
  const active = () => client.overview.get().threads.filter((row) => row.shelf === "active");
  // The server keeps the 25 newest settled threads in the list and holds the rest back.
  while (settled().length + client.older.get().count < 32) {
    const thread = await start(client, "multi-turn", `Old work ${settled().length + 1}`);
    await idle(thread);
    await client.settle(thread.get().ref, true);
    await until(
      client.overview,
      () => !active().some((row) => row.ref.threadId === thread.get().ref.threadId),
    );
    thread.close();
  }
  return { settled };
}

async function olderSettled(client: T3Client) {
  const { settled } = await older(client);
  report("the machine tells how many older threads it holds", true, client.older.get());
  const before = settled().length;
  const { count } = client.older.get();
  if (count === 0) return report("older threads", true, "none held back in this session yet");
  const loaded = await client.loadOlder();
  report(
    "older settled threads load into the list",
    loaded.ok && settled().length > before,
    `${before} -> ${settled().length}, ${client.older.get().count} left ${problem(loaded)}`,
  );
}

async function search(client: T3Client) {
  const thread = await start(client, "multi-turn", "Please count the zanzibar tatami mats.");
  await idle(thread);
  await client.rename(thread.get().ref, "Mat inventory");
  thread.close();
  const found = client.search();
  const started = performance.now();
  found.set("zanzibar");
  const hit = await until(found, (value) => value.hits.some((entry) => entry.messageId !== null));
  report("search finds a message", hit, {
    ms: Math.round(performance.now() - started),
    snippet: found.get().hits[0]?.snippet,
    title: found.get().hits[0]?.row.title,
  });
  found.set("Mat inv");
  report(
    "search finds a title at once",
    await until(found, (value) => value.hits[0]?.row.title === "Mat inventory", 1_000),
  );
  found.set("no such words anywhere qqq");
  report(
    "search ends without a hit",
    await until(found, (value) => !value.pending && value.hits.length === 0),
  );
  found.close();
}

async function suggest(client: T3Client) {
  const thread = await start(client, "multi-turn", "Suggest something.");
  await idle(thread);
  const box = client.suggest(thread.get().ref);
  box.update("Look at @READ", 13);
  const files = await until(box, (value) => !value.pending && value.items.length > 0);
  report("@ suggests files", files, box.get().items.slice(0, 2));
  box.update("/", 1);
  await pause(500);
  report(
    "/ answers",
    box.get().at !== null,
    `${box.get().items.length} commands of the test agent`,
  );
  box.update("costs $5", 8);
  await until(box, (value) => value.text === "costs $5");
  report("money is no skill", box.get().at === null);
  box.close();
  const other = client.overview.get().projects.map((project) => ({
    environmentId: project.environmentId,
    projectId: project.id,
  }))[0]!;
  const choices = client.modelsFor(other.environmentId, other.projectId);
  await until(choices, (value) => value.length > 0, 5_000);
  for (const provider of ["claudeAgent", "codex"]) {
    const model = choices.get().find((choice) => choice.selection.instanceId === provider);
    if (!model) continue;
    const fresh = client.suggest({ ...other, model: model.selection });
    fresh.update("/", 1);
    const some = await until(fresh, (value) => value.items.length > 0, 10_000);
    report(
      `/ for ${provider}`,
      true,
      some
        ? fresh
            .get()
            .items.slice(0, 3)
            .map((item) => item.label)
        : "none, not signed in there",
    );
    fresh.close();
  }
  thread.close();
}

/** One transparent pixel. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

async function attachments(client: T3Client) {
  const thread = await start(client, "multi-turn", "Look at my files.");
  await idle(thread);
  const path = NodePath.join(NodeOS.tmpdir(), "tui-probe-notes.txt");
  NodeFS.writeFileSync(path, "Trainingszeiten\n");
  const file = await thread.draft.attach({ path });
  const image = await thread.draft.attach({ name: "clipboard.png", bytes: PIXEL });
  NodeFS.rmSync(path);
  report(
    "attach a path and bytes",
    file.ok && image.ok,
    thread.draft.attachments.get().map(({ type, name }) => `${type} ${name}`),
  );
  const missing = await thread.draft.attach({ path: "/no/such/file.txt" });
  report("a missing file is explained", !missing.ok, problem(missing));
  thread.draft.set("What is in these?");
  const sent = await thread.send("What is in these?", "send");
  const arrived = await until(thread, (value) =>
    ofKind(value, "message").some(
      (entry) => entry.text === "What is in these?" && entry.attachments.length === 2,
    ),
  );
  report("both arrive, also after the original is gone", sent.ok && arrived, problem(sent));
  report(
    "the draft is empty again",
    thread.draft.attachments.get().length === 0 && thread.draft.get() === "",
  );
  thread.close();
}

async function fork(client: T3Client) {
  const thread = await start(client, "multi-turn", "Fork me.");
  await idle(thread);
  const early = await thread.send("Second turn.", "send");
  await until(thread, (value) => !value.running && replies(value).length > 1);
  const first = ofKind(thread.get(), "message").find(({ text }) => text === "Fork me.");
  const made = first ? await thread.fork(first.id) : { ok: false as const, message: "no message" };
  report("fork after the first turn", early.ok && made.ok, made);
  if (!made.ok) return;
  const { threadId } = made.ref;
  const row = () => client.overview.get().threads.find(({ ref }) => ref.threadId === threadId);
  report(
    "the list knows where it comes from",
    row()?.forkedFrom?.threadId === thread.get().ref.threadId,
    row(),
  );
  const copy = client.open(made.ref);
  await until(copy, (value) => !value.loading && messages(value, "Fork me.") === 1);
  report("it ends with that turn", messages(copy.get(), "Second turn.") === 0);
  await copy.send("Another way.", "send");
  report(
    "after an answer it can go back",
    await until(copy, (value) => !value.running && value.mergeTarget !== null, 20_000),
    copy.get().mergeTarget,
  );
  const merged = await copy.mergeBack();
  report("bring it back", merged.ok, merged);
  report("its thread says so", await until(thread, ({ mergeWaiting }) => mergeWaiting, 10_000));
  const latest = await thread.fork(null);
  report("fork the latest answer", latest.ok, latest);
  copy.close();
  thread.close();
}

async function rewind(client: T3Client) {
  for (const kind of ["project", "worktree"] as const) await rewindIn(client, kind);
}

async function rewindIn(client: T3Client, kind: "project" | "worktree") {
  const thread = await start(
    client,
    "multi-turn",
    "First step.",
    kind === "project" ? { kind } : { kind, base: null, fromOrigin: false },
  );
  await idle(thread);
  const second = await thread.send("Second step.", "send");
  if (!second.ok) return report("second message", false, second.message);
  await until(
    thread,
    (value) => messages(value, "Second step.") === 1 && !value.running && replies(value).length > 1,
  );
  const id = second.id as Parameters<ThreadHandle["rewind"]>[0];
  const possible = await thread.canRewind(id);
  report(`a thread in a ${kind} can go back`, possible?.files === (kind === "worktree"), possible);
  const url = thread.get().webUrl;
  report("the thread has an address for the browser", url !== null, url ?? "none");
  if (possible === null) {
    const refused = await thread.rewind(id, { files: false });
    report(
      "a refused rewind changes nothing",
      !refused.ok && messages(thread.get(), "Second step.") === 1,
      problem(refused),
    );
  } else {
    const back = await thread.rewind(id, { files: possible.files });
    report("back to before the second message", back.ok, problem(back));
    const gone = await until(thread, (value) => messages(value, "Second step.") === 0, 2_000);
    report("the message left the thread", gone, `${messages(thread.get(), "Second step.")} there`);
    report("its text is in the box", thread.draft.get() === "Second step.", thread.draft.get());
    const again = await thread.send("Second step, better.", "send");
    report(
      "the thread goes on from there",
      again.ok &&
        (await until(
          thread,
          (value) => messages(value, "Second step, better.") === 1 && !value.running,
        )),
      problem(again),
    );
  }
  thread.close();
}

async function worktrees(client: T3Client) {
  const project = client.overview.get().projects[0]!;
  const git = (cwd: string, ...args: ReadonlyArray<string>) =>
    NodeChildProcess.execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
  const base = "probe-base";
  if (git(project.path, "branch", "--list", base) === "") git(project.path, "branch", base);
  const listed = await client.branches(project.environmentId, project.id, "probe");
  report(
    "branches can be searched",
    listed.ok && listed.branches.some((branch) => branch.name === base),
    listed,
  );
  const thread = await start(client, "multi-turn", "Work apart.", {
    kind: "worktree",
    base,
    fromOrigin: false,
  });
  const running = await idle(thread);
  const { ref } = thread.get();
  const row = () =>
    client.overview.get().threads.find((entry) => entry.ref.threadId === ref.threadId);
  report("new thread in a worktree from a chosen branch", running, row()?.branch ?? "no branch");
  const known = await client.branches(project.environmentId, project.id, row()?.branch ?? "");
  const there = known.ok ? known.branches.find((entry) => entry.worktree !== null) : undefined;
  if (there?.worktree) {
    const beside = await client.startThread({
      environmentId: project.environmentId,
      projectId: project.id,
      text: "Work beside it.",
      model: replay("multi-turn"),
      workspace: { kind: "existing", path: there.worktree, branch: there.name },
      runtimeMode: "approval-required",
      interactionMode: "plan",
    });
    if (!beside.ok) report("start in a worktree that is there", false, beside.message);
    else {
      const second = client.open(beside.ref);
      await until(second, (value) => !value.loading && value.settings.modelLabel !== "");
      const found = client.overview
        .get()
        .threads.find((entry) => entry.ref.threadId === beside.ref.threadId);
      report("start in a worktree that is there", found?.branch === there.name, found?.branch);
      const { runtimeMode, interactionMode } = second.get().settings;
      report(
        "with chosen permissions and mode",
        runtimeMode === "approval-required" && interactionMode === "plan",
        { runtimeMode, interactionMode },
      );
      second.close();
    }
  }
  const folder = known.ok
    ? known.branches.find((branch) => branch.name === row()?.branch)?.worktree
    : null;
  if (!folder) return report("its folder is known", false, known);
  NodeFS.writeFileSync(NodePath.join(folder, "Größe und Maß.md"), "eins\nzwei\n");
  NodeFS.appendFileSync(
    NodePath.join(folder, "README.md"),
    "\n-- a line that looks like a header\n",
  );
  const working = client.diff(ref, { kind: "working" });
  await until(working, (value) => !value.loading);
  report("working tree diff", working.get().files.length === 2, working.get().files);
  for (const file of working.get().files) {
    const patch = await working.patch(file.id);
    report(
      `patch of ${file.path}`,
      patch.ok && patch.text.includes("@@"),
      patch.ok ? `${patch.text.length} characters` : patch.message,
    );
  }
  git(folder, "add", "-A");
  git(
    folder,
    "-c",
    "user.name=probe",
    "-c",
    "user.email=probe@example.invalid",
    "commit",
    "-q",
    "-m",
    "docs: sizes",
  );
  working.refresh();
  report(
    "refresh empties it after a commit",
    await until(working, (value) => !value.loading && value.files.length === 0),
  );
  working.close();
  const branch = client.diff(ref, { kind: "branch", base });
  await until(branch, (value) => !value.loading);
  const patch = await branch.patch(branch.get().files[0]?.id ?? "");
  report("branch diff", branch.get().files.length === 2 && patch.ok, branch.get());
  branch.close();
  const commits = await client.commits(ref, base);
  report(
    "commits of the branch",
    commits.ok && commits.commits[0]?.subject === "docs: sizes",
    commits,
  );
  if (commits.ok && commits.commits[0]) {
    const commit = client.diff(ref, { kind: "commit", sha: commits.commits[0].sha });
    await until(commit, (value) => !value.loading);
    report(
      "one commit's diff",
      commit.get().files.length === 2,
      commit.get().problem ?? commit.get().files.length,
    );
    commit.close();
  }
  // The second turn's snapshot holds what was written since the first one.
  await thread.send("And again.", "send");
  await until(
    thread,
    (value) => !value.running && messages(value, "And again.") === 1 && replies(value).length > 1,
  );
  await until(thread, (value) => ofKind(value, "changes").length > 0, 5_000);
  const changes = ofKind(thread.get(), "changes");
  const whole = client.diff(ref, { kind: "thread" });
  await until(whole, (value) => !value.loading);
  report(
    "thread diff",
    whole.get().problem === null,
    whole.get().files.map((file) => file.path),
  );
  whole.close();
  const last = changes.at(-1);
  if (last) {
    const turn = client.diff(ref, { kind: "turn", runId: last.runId });
    await until(turn, (value) => !value.loading);
    const first = await turn.patch(turn.get().files[0]?.id ?? "");
    report("turn diff", turn.get().files.length === last.files && first.ok, {
      said: last,
      files: turn.get().files.map((file) => file.path),
      problem: turn.get().problem,
    });
    turn.close();
  } else report("turn diff", true, "the test agent's turns changed no files");
  thread.close();
}

async function scratch(client: T3Client) {
  const { environmentId } = client.overview.get().projects[0]!;
  const opened = await client.scratch(environmentId);
  if (!opened.ok) return report("scratch project", false, opened.message);
  const project = client.overview.get().projects.find((entry) => entry.id === opened.projectId);
  report("scratch project is in the list", project?.scratch === true, project);
  const started = await client.startThread({
    environmentId,
    projectId: opened.projectId,
    text: "Just a question.",
    model: replay("multi-turn"),
    workspace: { kind: "project" },
  });
  report("a thread without a project", started.ok, problem(started));
}

/** Loading older pages must not move or rename what is on screen. */
async function memory(client: T3Client) {
  const known = client.overview.get().threads.find((row) => row.title === "Long thread");
  const longest = known ? client.open(known.ref) : await start(client, "multi-turn", "Turn 0");
  if (!known) {
    await client.rename(longest.get().ref, "Long thread");
    for (let turn = 1; turn <= 180; turn += 1) {
      await until(longest, (value) => !value.loading && !value.running);
      await longest.send(`Turn ${turn}`, "send");
      await until(longest, (value) => messages(value, `Turn ${turn}`) === 1);
    }
    return report("a long thread is ready; run this part again", true);
  }
  await until(longest, (value) => value.freshness === "live" && !value.loading);
  const heap = () => {
    globalThis.gc?.();
    return process.memoryUsage().heapUsed;
  };
  const ids = () => longest.get().entries.map((entry) => entry.key);
  const first = ids();
  const before = heap();
  let pages = 0;
  while (longest.get().hasEarlier && pages < 40) {
    const loaded = await longest.loadEarlier();
    if (!loaded.ok) {
      report("loading older pages", false, loaded.message);
      break;
    }
    pages += 1;
  }
  const all = ids();
  const after = heap();
  const kept = first.filter((id) => all.includes(id)).length;
  report("older pages keep the ids on screen", kept >= first.length - 1, {
    pages,
    entries: `${first.length} -> ${all.length}`,
    kept: `${kept} of ${first.length}`,
    kbPerEntry: Math.round((after - before) / 1024 / Math.max(1, all.length - first.length)),
  });
  longest.close();
}

export const areas = {
  search,
  suggest,
  attachments,
  rewind,
  fork,
  worktrees,
  scratch,
  memory,
  olderSettled,
};
