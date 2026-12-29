/** Files, Git and what else works on the folder of a thread. Needs a project called `probe-repo` with a remote. */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- a plain script
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import { pause, report, start, until } from "./probe-tools.ts";
import type { T3Client } from "./types.ts";

const said = (value: object) => ("message" in value ? String(value.message) : "");

async function ownProject(client: T3Client) {
  await until(
    client.overview,
    (value) => value.projects.some(({ title }) => title === "probe-repo"),
    5_000,
  );
  const project = client.overview.get().projects.find(({ title }) => title === "probe-repo");
  if (!project) throw new Error("This part needs the project probe-repo.");
  return {
    place: { environmentId: project.environmentId, projectId: project.id },
    folder: project.path,
  };
}

async function files(client: T3Client) {
  const { place, folder } = await ownProject(client);
  const on = (path: string) => NodePath.join(folder, path);
  NodeFS.mkdirSync(on("Übung"), { recursive: true });
  NodeFS.writeFileSync(on("Übung/Größe.md"), "eins\nzwölf zanzibar\n");
  NodeFS.writeFileSync(on("pixel.png"), new Uint8Array([137, 80, 78, 71, 0, 1, 2, 3]));
  const top = await client.listFolder(place, "");
  report(
    "list a folder, folders first",
    top.ok && top.entries[0]?.kind === "folder",
    top.ok ? top.entries.map(({ name }) => name) : top,
  );
  const below = await client.listFolder(place, "Übung");
  report(
    "list a folder below",
    below.ok && below.entries.some(({ path }) => path === "Übung/Größe.md"),
    below,
  );
  const found = await client.searchText(place, { query: "ZANZIBAR" });
  report(
    "search contents",
    found.ok && found.matches.some(({ line, ranges }) => line === 2 && ranges[0]?.start === 6),
    found,
  );
  const pattern = await client.searchText(place, { query: "zan[zi]+bar", regex: true });
  report("search with a pattern", pattern.ok && pattern.matches.length > 0, said(pattern));
  let named = await client.findFiles(place, "größe");
  for (let tries = 0; tries < 10 && named.ok && named.entries.length === 0; tries += 1) {
    await pause(500);
    named = await client.findFiles(place, "größe");
  }
  report("search names", named.ok && named.entries.length > 0, named);

  const read = await client.readFile(place, "Übung/Größe.md");
  if (!read.ok) return report("read a file", false, read.message);
  report(
    "read a file",
    read.file.text === "eins\nzwölf zanzibar\n" && read.file.revision !== null,
    read.file,
  );
  const image = await client.readFile(place, "pixel.png");
  report("a file that is not text says so", image.ok && image.file.text === null, said(image));
  const bytes = await client.readFileBytes(place, "pixel.png");
  report(
    "its bytes arrive",
    bytes.ok && bytes.bytes.length === 8 && bytes.bytes[0] === 137,
    said(bytes),
  );
  const gone = await client.readFile(place, "nowhere.md");
  report("a missing file is explained", !gone.ok, said(gone));

  const saved = await client.writeFile(place, "Übung/Größe.md", "mein Text\n", read.file.revision);
  report(
    "save",
    saved.ok && NodeFS.readFileSync(on("Übung/Größe.md"), "utf8") === "mein Text\n",
    saved,
  );
  NodeFS.writeFileSync(on("Übung/Größe.md"), "vom Agenten\n");
  const clash = await client.writeFile(
    place,
    "Übung/Größe.md",
    "noch einer\n",
    saved.ok ? saved.revision : "",
  );
  const theirs = !clash.ok && clash.conflict ? clash.theirs : null;
  report(
    "a conflict saves nothing and shows theirs",
    theirs?.text === "vom Agenten\n" &&
      NodeFS.readFileSync(on("Übung/Größe.md"), "utf8") === "vom Agenten\n",
    clash,
  );
  const forced = await client.writeFile(
    place,
    "Übung/Größe.md",
    "noch einer\n",
    theirs?.revision ?? "",
  );
  report("saving over theirs on purpose", forced.ok, said(forced));
  const fresh = await client.writeFile(place, "neu/Datei.md", "neu\n", null);
  const again = await client.writeFile(place, "neu/Datei.md", "anders\n", null);
  report("a new file never replaces one", fresh.ok && !again.ok && again.conflict, said(again));
  NodeFS.rmSync(on("neu/Datei.md"));
  const deleted = await client.writeFile(
    place,
    "neu/Datei.md",
    "x\n",
    fresh.ok ? fresh.revision : "",
  );
  report(
    "a deleted file is a conflict",
    !deleted.ok && deleted.conflict && deleted.theirs === null,
    said(deleted),
  );
  const outside = await client.writeFile(place, "../escape.md", "x", null);
  report(
    "nothing is written outside",
    !outside.ok && !NodeFS.existsSync(on("../escape.md")),
    said(outside),
  );
  const editors = await client.editors(place.environmentId);
  report("editors of that machine", editors.ok, editors);
}

async function git(client: T3Client) {
  const { place, folder } = await ownProject(client);
  const on = (path: string) => NodePath.join(folder, path);
  const stamp = Date.now();
  const repo = client.git(place);
  await until(repo, (value) => !value.loading && value.branch !== null);
  const branch = repo.get().branch!;
  NodeFS.writeFileSync(on("one.md"), `one ${stamp}\n`);
  NodeFS.writeFileSync(on("two ä.md"), `two ${stamp}\n`);
  await repo.refresh();
  report(
    "changed files, new ones too",
    await until(repo, (value) =>
      ["one.md", "two ä.md"].every((path) => value.files.some((file) => file.path === path)),
    ),
    repo.get(),
  );
  const labels = new Set<string>();
  const stop = repo.subscribe(() => labels.add(repo.get().running?.label ?? ""));
  const committed = await repo.run("commit", { message: "docs: one only", files: ["one.md"] });
  report(
    "commit only what was chosen",
    committed.ok &&
      (await until(
        repo,
        (value) =>
          value.files.some((file) => file.path === "two ä.md") &&
          !value.files.some((file) => file.path === "one.md"),
        5_000,
      )),
    committed,
  );
  report("progress is shown", labels.size > 1, [...labels]);
  report("nothing chosen is refused", !(await repo.run("commit", { files: [] })).ok);
  report("ahead of the remote", await until(repo, (value) => value.ahead > 0, 5_000), {
    ahead: repo.get().ahead,
    next: repo.get().next,
    confirm: Object.keys(repo.get().confirm),
  });
  const rest = await repo.run("commit_push", { message: "docs: the rest" });
  report(
    "commit and push",
    rest.ok && (await until(repo, (value) => value.ahead === 0 && value.files.length === 0, 5_000)),
    rest,
  );
  report(
    "steps say why they cannot be done",
    repo.get().steps.some((step) => step.unavailable !== null),
    repo.get().steps,
  );

  const name = `probe ${stamp}`;
  const made = await repo.createBranch(name);
  report(
    "create a branch",
    made.ok && (await until(repo, (value) => value.branch !== branch, 5_000)),
    repo.get().branch,
  );
  const second = await repo.createBranch(name);
  report("the same name again is explained", !second.ok, said(second));
  report(
    "switch back",
    (await repo.switchTo(branch)).ok &&
      (await until(repo, (value) => value.branch === branch, 5_000)),
  );
  report(
    "a branch that is not there is explained",
    !(await repo.switchTo("no-such-branch")).ok,
    said(await repo.switchTo("no-such-branch")),
  );
  const pulled = await repo.pull();
  report("pull", pulled.ok, pulled);

  NodeFS.writeFileSync(on(".git/hooks/pre-commit"), "#!/bin/sh\necho checking >&2\nexit 1\n", {
    mode: 0o755,
  });
  NodeFS.writeFileSync(on("three.md"), "three\n");
  const hooked = await repo.run("commit", { message: "docs: refused" });
  NodeFS.rmSync(on(".git/hooks/pre-commit"));
  NodeFS.rmSync(on("three.md"));
  report(
    "a failing hook is explained",
    !hooked.ok && hooked.output?.includes("checking") === true,
    hooked,
  );
  const hosts = await repo.hosts();
  report("where it could be published", hosts.ok, hosts.ok ? hosts.hosts.slice(0, 2) : hosts);
  stop();
  repo.close();

  const thread = await start(client, "multi-turn", "Work apart on Git.", {
    kind: "worktree",
    base: null,
    fromOrigin: false,
  });
  await until(thread, (value) => !value.loading && !value.running && value.entries.length > 1);
  const apart = client.git(thread.get().ref);
  await until(apart, (value) => value.branch !== null && value.branch !== "main", 10_000);
  const { ref } = thread.get();
  const renamed = await apart.createBranch(`probe/own ${stamp}`);
  report(
    "a thread's branch follows in the list",
    renamed.ok &&
      (await until(
        client.overview,
        (value) =>
          value.threads.find((row) => row.ref.threadId === ref.threadId)?.branch ===
          apart.get().branch,
        5_000,
      )),
    { said: said(renamed), branch: apart.get().branch },
  );
  apart.close();
  thread.close();
}

export const work = { files, git };
