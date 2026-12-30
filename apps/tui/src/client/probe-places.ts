/** Projects, worktrees and how a new one is set up. Makes and removes everything it needs below `~/t/data-places`. */
// oxlint-disable effecttsgo/node-builtin-import -- a plain script
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { ofKind, pause, replay, report, start, until } from "./probe-tools.ts";
import type { T3Client } from "./types.ts";

const ROOT = NodePath.join(NodeOS.homedir(), "t/data-places");
const said = (value: object) => ("message" in value ? String(value.message) : "");
const git = (cwd: string, ...args: ReadonlyArray<string>) =>
  NodeChildProcess.execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    cwd,
    encoding: "utf8",
  });
export function repository(name: string) {
  const path = NodePath.join(ROOT, name);
  NodeFS.mkdirSync(path, { recursive: true });
  git(path, "init", "-q", "-b", "main");
  git(path, "config", "user.name", "probe");
  git(path, "config", "user.email", "probe@example.org");
  NodeFS.writeFileSync(NodePath.join(path, "README.md"), `# ${name}\n`);
  git(path, "add", ".");
  git(path, "commit", "-qm", "init");
  return path;
}

async function projects(client: T3Client) {
  NodeFS.rmSync(ROOT, { recursive: true, force: true });
  const path = repository("Größe");
  NodeFS.mkdirSync(NodePath.join(ROOT, "ohne git"));
  const { environmentId } = client.overview.get().projects[0]!;
  const find = (id: ProjectId) =>
    client.overview.get().projects.find((project) => project.id === id);
  const folders = await client.findFolders(environmentId, `${ROOT}/`);
  report(
    "complete a path",
    folders.ok &&
      folders.folders.some(({ name, repository: is }) => name === "Größe" && is) &&
      folders.folders.some(({ name, repository: is }) => name === "ohne git" && !is),
    folders,
  );
  const home = await client.findFolders(environmentId, "");
  report("from the home folder without one", home.ok && home.folders.length > 0, said(home));
  const wrong = await client.addProject(environmentId, `${ROOT}/nowhere`);
  report("a folder that is not there is explained", !wrong.ok, said(wrong));
  const added = await client.addProject(environmentId, path);
  if (!added.ok) return report("add a folder", false, added.message);
  const { projectId } = added;
  report("add a folder", find(projectId) !== undefined, find(projectId));
  const again = await client.addProject(environmentId, `${path}/`);
  report("adding it twice finds it", again.ok && again.projectId === projectId, again);

  const named = await client.updateProject(environmentId, projectId, {
    title: "Größen",
    pinned: true,
  });
  report(
    "rename and pin",
    named.ok &&
      (await until(
        client.overview,
        () => find(projectId)?.title === "Größen" && find(projectId)?.pinned === true,
      )),
    said(named),
  );
  report("a pinned one leads", client.overview.get().projects[0]?.id === projectId);
  await client.updateProject(environmentId, projectId, { pinned: false, archived: true });
  report("archive", await until(client.overview, () => find(projectId)?.archived === true));
  await client.updateProject(environmentId, projectId, { archived: false });
  await until(client.overview, () => find(projectId)?.archived === false);
  const first = client.overview.get().projects.find(({ pinned }) => !pinned)!;
  const moved = await client.moveProject(environmentId, projectId, first.id);
  report(
    "move to the front",
    moved.ok && client.overview.get().projects.find(({ pinned }) => !pinned)?.id === projectId,
    said(moved),
  );

  const made = await client.createProject(environmentId, { parent: ROOT, name: "Neues" });
  report("create in a folder", made.ok && NodeFS.existsSync(`${ROOT}/Neues/.git`), made);
  const twice = await client.createProject(environmentId, { parent: ROOT, name: "Neues" });
  report("never over an existing one", !twice.ok, said(twice));
  const own = await client.createProject(environmentId, { parent: null, name: "Probe place" });
  report("create where T3 keeps them", own.ok, own.ok ? find(own.projectId) : own);

  const thread = await client.startThread({
    environmentId,
    projectId,
    text: "Stay.",
    model: replay("multi-turn"),
    workspace: { kind: "project" },
  });
  await until(client.overview, () => (find(projectId)?.threads ?? 0) === 1);
  report("it counts its threads", thread.ok && find(projectId)?.threads === 1);
  const kept = await client.removeProject(environmentId, projectId, { threads: "keep" });
  report("not without its threads", !kept.ok, said(kept));
  for (const id of [projectId, made.ok ? made.projectId : null, own.ok ? own.projectId : null]) {
    if (id === null) continue;
    const where = find(id)?.path;
    const gone = await client.removeProject(environmentId, id, { threads: "delete" });
    report(
      "remove",
      gone.ok && (await until(client.overview, () => find(id) === undefined)),
      said(gone),
    );
    if (where && id !== projectId) NodeFS.rmSync(where, { recursive: true, force: true });
  }
  report("its files stay", NodeFS.existsSync(`${path}/README.md`));

  const scratch = await client.scratch(environmentId);
  if (!scratch.ok) return report("scratch", false, scratch.message);
  const loose = await client.startThread({
    environmentId,
    projectId: scratch.projectId,
    text: "Something new.",
    model: replay("multi-turn"),
    workspace: { kind: "project" },
  });
  if (!loose.ok) return report("a thread without a project", false, loose.message);
  const page = client.open(loose.ref);
  await until(page, (value) => !value.running && ofKind(value, "message").length > 1);
  const promoted = await client.projectFromThread(loose.ref, { title: "Aus Scratch" });
  report(
    "a thread's folder becomes a project",
    promoted.ok &&
      (await until(client.overview, () => find(promoted.projectId)?.title === "Aus Scratch")),
    promoted.ok ? find(promoted.projectId) : promoted,
  );
  const other = await start(client, "multi-turn", "In a project.");
  const refused = await client.projectFromThread(other.get().ref, { title: "No" });
  report("not from a thread of a project", !refused.ok, said(refused));
  if (promoted.ok)
    await client.removeProject(environmentId, promoted.projectId, { threads: "delete" });
  other.close();
  page.close();
  NodeFS.rmSync(ROOT, { recursive: true, force: true });
}

async function setup(client: T3Client) {
  NodeFS.rmSync(ROOT, { recursive: true, force: true });
  const path = repository("setup");
  const script = (command: string) =>
    NodeFS.writeFileSync(
      NodePath.join(path, "t3.json"),
      JSON.stringify({
        scripts: [
          { id: "setup", name: "Setup", command, icon: "configure", runOnWorktreeCreate: true },
        ],
      }),
    );
  script("echo Zeile eins; sleep 4; echo fertig");
  git(path, "add", ".");
  git(path, "commit", "-qm", "setup");
  const { environmentId } = client.overview.get().projects[0]!;
  const added = await client.addProject(environmentId, path);
  if (!added.ok) return report("add", false, added.message);
  const begin = (base: string | null) =>
    client.startThread({
      environmentId,
      projectId: added.projectId,
      text: "Apart.",
      model: replay("multi-turn"),
      workspace: { kind: "worktree", base, fromOrigin: false },
    });
  const started = await begin(null);
  if (!started.ok) return report("start in a worktree", false, started.message);
  const thread = client.open(started.ref);
  report(
    "the setup shows",
    await until(thread, (value) => value.setup !== null),
    thread.get().setup,
  );
  report(
    "as an entry too",
    ofKind(thread.get(), "setup")[0]?.state === "running",
    thread.get().entries.map(({ kind }) => kind),
  );
  const seen: Array<string> = [];
  const stop = thread.subscribe(() => {
    for (const stage of thread.get().setup?.stages ?? [])
      if (!seen.includes(`${stage.id} ${stage.state}`)) seen.push(`${stage.id} ${stage.state}`);
  });
  report(
    "the agent answers",
    await until(thread, (value) => !value.running && ofKind(value, "message").length > 1, 40_000),
    seen,
  );
  report(
    "and the setup leaves",
    await until(thread, (value) => value.setup === null, 15_000),
    thread.get().setup,
  );
  stop();
  thread.close();

  // Slow enough to be stopped on the way: a hook runs while files are checked out.
  NodeFS.writeFileSync(NodePath.join(path, ".git/hooks/post-checkout"), "#!/bin/sh\nsleep 6\n", {
    mode: 0o755,
  });
  const slow = await begin("main");
  if (!slow.ok) return report("start another", false, slow.message);
  const waiting = client.open(slow.ref);
  await until(waiting, (value) => value.setup?.canCancel === true);
  const cancelled = await waiting.cancelSetup();
  report(
    "cancel",
    cancelled.ok && (await until(waiting, (value) => value.setup?.state === "cancelled", 15_000)),
    said(cancelled),
  );
  NodeFS.rmSync(NodePath.join(path, ".git/hooks/post-checkout"));
  report(
    "it can be tried again",
    await until(waiting, (value) => value.setup?.canRetry === true, 10_000),
    waiting.get().setup,
  );
  const again = await waiting.retrySetup();
  report(
    "and then works",
    again.ok &&
      (await until(
        waiting,
        (value) => !value.running && ofKind(value, "message").length > 1,
        40_000,
      )),
    said(again),
  );
  waiting.close();
  await client.removeProject(environmentId, added.projectId, { threads: "delete" });
  NodeFS.rmSync(ROOT, { recursive: true, force: true });
}

async function clone(client: T3Client) {
  NodeFS.rmSync(ROOT, { recursive: true, force: true });
  const source = repository("quelle");
  const { environmentId } = client.overview.get().projects[0]!;
  const one = client.clone(environmentId, { url: `file://${source}`, into: ROOT, name: "Größe" });
  report("clone", await until(one, ({ state }) => state === "done"), one.get());
  const { projectId } = one.get();
  report(
    "it is a project",
    await until(client.overview, ({ projects: list }) => list.some(({ id }) => id === projectId)),
  );
  report("with its files", NodeFS.existsSync(`${ROOT}/Größe/README.md`));
  one.close();

  const lost = client.clone(environmentId, {
    url: `file://${ROOT}/spaeter`,
    into: ROOT,
    name: "b",
  });
  report("a missing one fails", await until(lost, ({ state }) => state === "failed"), lost.get());
  repository("spaeter");
  const again = await lost.retry();
  report(
    "and works on another try",
    again.ok && (await until(lost, ({ state }) => state === "done")),
    said(again),
  );
  lost.close();

  const heavy = repository("schwer");
  for (let index = 0; index < 60; index += 1)
    NodeFS.writeFileSync(NodePath.join(heavy, `${index}.bin`), NodeCrypto.randomBytes(1024 * 1024));
  git(heavy, "add", ".");
  git(heavy, "commit", "-qm", "heavy");
  const large = client.clone(environmentId, {
    url: `file://${heavy}`,
    into: ROOT,
    name: "large",
  });
  report(
    "a large one says how far it is",
    await until(large, ({ percent }) => percent !== null, 30_000),
    large.get(),
  );
  const stopped = await large.cancel();
  report(
    "cancel",
    stopped.ok && (await until(large, ({ state }) => state === "cancelled")),
    said(stopped),
  );
  large.close();
  const short = await client.findRepositories(environmentId, "scoreboard");
  report("a name alone is not enough", !short.ok, said(short));
  const full = await client.findRepositories(environmentId, "pingdotgg/t3code");
  report("nobody is signed in here", !full.ok, said(full));
  for (const project of client.overview.get().projects)
    if (project.path.startsWith(ROOT))
      await client.removeProject(environmentId, project.id, { threads: "delete" });
  NodeFS.rmSync(ROOT, { recursive: true, force: true });
}

async function worktreeList(client: T3Client) {
  NodeFS.rmSync(ROOT, { recursive: true, force: true });
  const path = repository("baum");
  const { environmentId } = client.overview.get().projects[0]!;
  const added = await client.addProject(environmentId, path);
  if (!added.ok) return report("add", false, added.message);
  const { projectId } = added;
  const make = (name: string) => {
    git(path, "worktree", "add", "-q", "-b", name, NodePath.join(ROOT, `wt-${name}`), "main");
    return NodePath.join(ROOT, `wt-${name}`);
  };
  const clean = make("sauber");
  NodeFS.writeFileSync(NodePath.join(make("offen"), "neu.md"), "x\n");
  const list = async () => {
    const read = await client.worktrees(environmentId, projectId);
    return read.ok ? read.worktrees : [];
  };
  const first = await list();
  report(
    "worktrees and why they stay",
    first[0]?.branch === "sauber" &&
      first[0].keptBecause === null &&
      first.find(({ branch }) => branch === "offen")?.changed === true,
    first,
  );
  const started = await client.startThread({
    environmentId,
    projectId,
    text: "Wander.",
    model: replay("multi-turn"),
    workspace: { kind: "project" },
  });
  if (!started.ok) return report("start", false, started.message);
  const thread = client.open(started.ref);
  await until(thread, (value) => !value.running && ofKind(value, "message").length > 1);
  const row = () =>
    client.overview.get().threads.find(({ ref }) => ref.threadId === started.ref.threadId);
  const settled = async (to: Parameters<T3Client["moveThread"]>[1]) => {
    let moved = await client.moveThread(started.ref, to);
    for (
      let tries = 0;
      !moved.ok && moved.message.includes("checkpoint") && tries < 10;
      tries += 1
    ) {
      await pause(500);
      moved = await client.moveThread(started.ref, to);
    }
    return moved;
  };
  const there = await settled({ kind: "existing", path: clean, branch: "sauber" });
  report(
    "move into a worktree",
    there.ok &&
      (await until(client.overview, () => row()?.worktree === clean && row()?.branch === "sauber")),
    there.ok ? row() : there,
  );
  report("now it is used", (await list()).find(({ path: at }) => at === clean)?.threads === 1);
  const refused = await client.removeWorktree(environmentId, projectId, clean);
  report("so it is not removed", !refused.ok, said(refused));
  const own = await settled({ kind: "worktree", base: null, fromOrigin: false });
  report(
    "move into a new one",
    own.ok && (await until(client.overview, () => row()?.branch?.startsWith("t3/") === true)),
    own.ok ? row() : own,
  );
  await thread.send("Go on here.", "send");
  report(
    "it works there",
    await until(thread, (value) => !value.running && ofKind(value, "message").length > 3),
  );
  const home = await settled({ kind: "project" });
  report(
    "and back",
    home.ok && (await until(client.overview, () => row()?.worktree === null)),
    home.ok ? row() : home,
  );
  const gone = await client.removeWorktree(environmentId, projectId, clean);
  report("an unused one goes", gone.ok && !NodeFS.existsSync(clean), said(gone));
  const forced = await client.removeWorktree(environmentId, projectId, `${ROOT}/wt-offen`, {
    force: true,
  });
  report(
    "one with changes only on purpose",
    forced.ok && !NodeFS.existsSync(`${ROOT}/wt-offen`),
    said(forced),
  );
  for (const left of await list())
    await client.removeWorktree(environmentId, projectId, left.path, { force: true });
  thread.close();
  await client.removeProject(environmentId, projectId, { threads: "delete" });
  NodeFS.rmSync(ROOT, { recursive: true, force: true });
}

async function repositories(client: T3Client) {
  NodeFS.rmSync(ROOT, { recursive: true, force: true });
  const path = repository("haupt");
  const beside = repository("neben");
  const { environmentId } = client.overview.get().projects[0]!;
  const added = await client.addProject(environmentId, path);
  if (!added.ok) return report("add", false, added.message);
  const { projectId } = added;
  const tracked = await client.addRepository(environmentId, projectId, `${beside}/`);
  const read = await client.repositories({ environmentId, projectId });
  report(
    "a second repository",
    tracked.ok &&
      read.ok &&
      read.repositories[0]?.path === beside &&
      read.repositories[0].state === "repository",
    read,
  );
  const started = await client.startThread({
    environmentId,
    projectId,
    text: "Both.",
    model: replay("multi-turn"),
    workspace: { kind: "worktree", base: null, fromOrigin: false },
  });
  if (!started.ok) return report("start", false, started.message);
  const { ref } = started;
  const thread = client.open(ref);
  await until(thread, (value) => !value.running && ofKind(value, "message").length > 1, 30_000);
  const own = await client.repositories(ref);
  const folder = own.ok ? own.repositories[0]?.folder : undefined;
  report("the thread has its own copy of it", folder !== undefined && folder !== beside, own);
  if (folder === undefined) return thread.close();
  NodeFS.writeFileSync(NodePath.join(folder, "neu.md"), "neu\n");
  const diff = client.diff(ref, { kind: "working", repository: folder });
  report("its changes", await until(diff, ({ files }) => files[0]?.path === "neu.md"), diff.get());
  diff.close();
  const branch = () =>
    client.overview.get().threads.find((row) => row.ref.threadId === ref.threadId)?.branch;
  const before = branch();
  const repo = client.git({ ...ref, repository: folder });
  report("its Git", await until(repo, ({ files }) => files.length === 1), repo.get());
  const committed = await repo.run("commit", { message: "docs: neu" });
  report(
    "commit there",
    committed.ok && git(folder, "log", "-1", "--format=%s").trim() === "docs: neu",
    said(committed),
  );
  await repo.createBranch("anders");
  report(
    "its branch is not the thread's",
    (await until(repo, (value) => value.branch === "anders")) && branch() === before,
    branch() ?? "none",
  );
  git(folder, "remote", "add", "origin", "nowhere::x");
  await repo.refresh();
  const lost = await repo.run("push");
  report(
    "a first push in a shell says where",
    !lost.ok && lost.shell === "git push -u origin HEAD",
    lost,
  );
  repo.close();
  const branches = await client.branches({ ...ref, repository: folder }, "and");
  report("its branches", branches.ok && branches.branches[0]?.name === "anders", branches);
  const history = await client.commits({ ...ref, repository: folder });
  report("its commits", history.ok && history.commits[0]?.subject === "docs: neu", history);
  thread.close();

  NodeFS.writeFileSync(
    NodePath.join(path, "t3.json"),
    JSON.stringify({ worktreeLayout: { create: "echo hello && exit 3" } }),
  );
  const asked = await client.layoutCommands(environmentId, projectId);
  report("a command to approve", asked.ok && asked.commands[0]?.approved === false, asked);
  if (asked.ok) {
    const other = await client.approveLayoutCommands(environmentId, projectId, [
      { kind: "create", command: "echo else" },
    ]);
    report(
      "not another text",
      !other.ok ||
        !(await client
          .layoutCommands(environmentId, projectId)
          .then((now) => now.ok && now.commands[0]?.approved)),
      said(other),
    );
    const yes = await client.approveLayoutCommands(environmentId, projectId, asked.commands);
    const now = await client.layoutCommands(environmentId, projectId);
    report(
      "approve what was shown",
      yes.ok && now.ok && now.commands[0]?.approved === true,
      said(yes),
    );
  }
  const out = await client.removeRepository(environmentId, projectId, beside);
  const left = await client.repositories({ environmentId, projectId });
  report("take it out again", out.ok && left.ok && left.repositories.length === 0, said(out));
  await client.removeProject(environmentId, projectId, { threads: "delete" });
  NodeFS.rmSync(ROOT, { recursive: true, force: true });
}

export const places = { repositories, worktreeList, clone, projects, setup };
