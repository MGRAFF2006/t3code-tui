/** Projects, worktrees and how a new one is set up. Makes and removes everything it needs below `~/t/data-places`. */
// oxlint-disable effecttsgo/node-builtin-import -- a plain script
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { ofKind, replay, report, start, until } from "./probe-tools.ts";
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

export const places = { projects };
