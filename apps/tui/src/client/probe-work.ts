/** Files, Git and what else works on the folder of a thread. Needs a project called `probe-repo` with a remote. */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- a plain script
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { Terminal } from "./areas/terminals/types.ts";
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
  const settings = NodeFS.readFileSync(on(".git/config"), "utf8");
  // Git has no such transport, and T3 no word for that.
  NodeFS.writeFileSync(
    on(".git/config"),
    `${settings}\n[remote "origin"]\n\tpushurl = nowhere::x\n`,
  );
  NodeFS.writeFileSync(on("four.md"), "four\n");
  const lost = await repo.run("commit_push", { message: "docs: four" });
  NodeFS.writeFileSync(on(".git/config"), settings);
  report(
    "a push Git refuses names the step and where to read more",
    !lost.ok && lost.shell === "git push",
    lost,
  );
  await repo.run("push");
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

async function terminals(client: T3Client) {
  const thread = await start(client, "multi-turn", "Work in a shell.");
  await until(thread, (value) => !value.loading && !value.running && value.entries.length > 1);
  const { ref } = thread.get();
  const mine = () =>
    client.terminals.get().terminals.filter((row) => row.ref.threadId === ref.threadId);
  const reader = (terminal: Terminal) => {
    const seen = { text: "", resets: 0, pieces: 0 };
    const stop = terminal.output((chunk) => {
      seen.pieces += 1;
      if (chunk.reset) {
        seen.resets += 1;
        seen.text = "";
      }
      seen.text += chunk.data;
    });
    const shows = async (text: string, ms = 8_000) => {
      const end = performance.now() + ms;
      while (!seen.text.includes(text) && performance.now() < end) await pause(20);
      return seen.text.includes(text);
    };
    return { seen, stop, shows };
  };
  const shell = client.terminal(ref, null, { columns: 90, rows: 25 });
  const read = reader(shell);
  report(
    "a new shell starts",
    await until(shell, (value) => value.status === "running"),
    shell.get(),
  );
  shell.write("echo ei''ns $COLUMNS\r");
  report("what is typed runs, in its size", await read.shows("eins 90"));
  const typed = performance.now();
  shell.write("#");
  await read.shows("#", 2_000);
  report("echo of a key", true, `${Math.round(performance.now() - typed)} ms`);
  shell.write("\x03");
  shell.resize({ columns: 71, rows: 20 });
  report(
    "a new size arrives",
    await until(shell, (value) => value.size?.columns === 71, 5_000),
    shell.get().size,
  );
  shell.write("echo ß''日本 $(tput cols)\r");
  report("umlauts and the new size", await read.shows("ß日本 71"));
  const long = "x".repeat(200_000);
  shell.write(
    `cat > /dev/null << 'E'\r${`${long.slice(0, 1_000)}\r`.repeat(150)}E\recho after''wards\r`,
  );
  report("a long paste arrives whole and in order", await read.shows("afterwards", 20_000));
  read.seen.pieces = 0;
  shell.write("seq 1 200000; echo do''ne\r");
  report("a flood ends", await read.shows("done", 30_000), {
    pieces: read.seen.pieces,
    resets: read.seen.resets,
    kept: read.seen.text.length,
  });
  shell.write("sleep 30\r");
  report(
    "the list says that something runs",
    await until(client.terminals, () => mine().some((row) => row.running), 10_000),
    mine(),
  );
  report(
    "and so does the thread's row",
    await until(
      client.overview,
      (value) =>
        value.threads.find((row) => row.ref.threadId === ref.threadId)?.terminalRunning === true,
      5_000,
    ),
  );
  read.stop();
  shell.close();

  const again = client.terminal(ref, shell.get().id, { columns: 71, rows: 20 });
  const second = reader(again);
  report(
    "looking away keeps the shell and its scrollback",
    await second.shows("done"),
    second.seen.resets,
  );
  again.write("\x03");
  again.write("echo still''here\r");
  report("Ctrl+C reaches it", await second.shows("stillhere"));
  await again.clear();
  await pause(500);
  report("clear", second.seen.text.endsWith("\x1b[H\x1b[2J\x1b[3J"), {
    resets: second.seen.resets,
    end: second.seen.text.slice(-300),
  });
  const other = client.terminal(
    ref,
    null,
    { columns: 80, rows: 24 },
    { id: "x", name: "Test", command: "echo act''ion" },
  );
  const third = reader(other);
  report(
    "a second one runs a project's action",
    other.get().id !== again.get().id && (await third.shows("action")),
    other.get(),
  );
  other.write("exit\r");
  report(
    "exit ends it",
    await until(other, (value) => value.status === "ended"),
    other.get().status,
  );
  other.close();
  report(
    "end the first",
    (await again.end()).ok && (await until(client.terminals, () => mine().length === 0, 5_000)),
    mine(),
  );
  again.close();
  const actions = await client.projectActions(ref);
  report("project actions", actions.ok, actions);
  thread.close();
}

async function agents(client: T3Client) {
  const thread = await start(client, "multi-turn", "Something to talk about.");
  await until(thread, (value) => !value.loading && !value.running && value.entries.length > 1);
  const { ref } = thread.get();
  const list = client.agents(ref);
  report(
    "a thread without agents says so",
    await until(list, (value) => !value.loading),
    list.get(),
  );
  list.close();
  // Needs the second test agent of docs/operations/00_development.md, "Replay provider", as `devReplayV2`.
  const project = client.overview.get().projects[0]!;
  const choices = client.modelsFor(project.environmentId, project.id);
  if (
    await until(
      choices,
      (value) => value.some(({ selection }) => selection.instanceId === "devReplayV2"),
      3_000,
    )
  ) {
    const busy = await client.startThread({
      environmentId: project.environmentId,
      projectId: project.id,
      text: "Use agents.",
      model: { instanceId: "devReplayV2", model: "subagents" } as never,
      workspace: { kind: "project" },
    });
    if (!busy.ok) return report("a thread with agents", false, busy.message);
    const boss = client.open(busy.ref);
    const crew = client.agents(busy.ref);
    report(
      "agents appear",
      await until(crew, (value) => value.agents.length > 0, 20_000),
      crew.get(),
    );
    await until(crew, (value) => value.agents.some((row) => row.canStop), 5_000);
    const target = crew.get().agents.find((row) => row.canStop);
    report(
      "stop one",
      true,
      target ? await crew.stop(target.key) : "none can be stopped, as with this test agent",
    );
    const fold = () => boss.get().entries.find((entry) => entry.kind === "fold");
    report(
      "the turn's line counts them",
      await until(
        boss,
        () => {
          const line = fold();
          return line?.kind === "fold" && (line.agents?.total ?? 0) > 0;
        },
        5_000,
      ),
      fold(),
    );
    const line = fold();
    if (line?.kind === "fold" && !line.open) boss.toggle(line.key);
    report(
      "and opens to show them",
      await until(boss, (value) => value.entries.some((entry) => entry.kind === "subagent"), 5_000),
      boss.get().entries.map((entry) => entry.kind),
    );
    await until(boss, (value) => !value.running, 30_000);
    report("and ends", true, {
      agents: crew
        .get()
        .agents.map(
          ({ label, state, model, progress }) => `${label}: ${state}, ${model}, ${progress}`,
        ),
      background: boss.get().background,
    });
    const own = crew.get().agents.find((row) => row.thread !== null)?.thread;
    if (own) {
      const child = client.open(own);
      report(
        "an agent's conversation opens and names its parent",
        await until(
          child,
          (value) => !value.loading && value.parent?.ref.threadId === busy.ref.threadId,
          8_000,
        ),
        child.get().parent,
      );
      child.close();
    }
    if (boss.get().background.length > 0) {
      const ended = await boss.interrupt();
      report(
        "what goes on in the background can be stopped",
        ended.ok && (await until(boss, (value) => value.background.length === 0, 15_000)),
        { said: said(ended), left: boss.get().background.length },
      );
    }
    crew.close();
    boss.close();
  }
  const side = await client.sideChat(ref);
  if (!side.ok) return report("side chat", false, side.message);
  const chat = client.open(side.ref);
  await until(chat, (value) => !value.loading && value.settings.modelLabel !== "");
  report(
    "a side chat knows its parent",
    chat.get().parent?.ref.threadId === ref.threadId,
    chat.get().parent,
  );
  const asked = await chat.send("Only between us.", "send");
  report(
    "it answers",
    asked.ok &&
      (await until(
        chat,
        (value) =>
          value.entries.some(
            (entry) => entry.kind === "message" && entry.text === "Only between us.",
          ) && !value.running,
      )),
    said(asked),
  );
  report(
    "the original does not hear it",
    !thread
      .get()
      .entries.some((entry) => entry.kind === "message" && entry.text === "Only between us."),
  );
  chat.close();

  await thread.setModel({ instanceId: "devReplay", model: "bench-stream" } as never);
  await thread.send("Go on.", "send");
  await until(thread, (value) => value.running);
  await thread.send("Later.", "queue");
  const queued = () => thread.get().entries.find((entry) => entry.kind === "queued");
  await until(thread, () => queued() !== undefined);
  const id = queued()!.key;
  thread.draft.set("my own thought");
  const box = thread.queuedBox(id);
  await box.attach({ name: "note.txt", bytes: new TextEncoder().encode("Notiz") });
  const edited = await thread.editQueued(id, "Later, with a file.", box.attachments.get());
  report(
    "a queued message takes a file",
    edited.ok &&
      (await until(thread, () => {
        const entry = queued();
        return (
          entry?.kind === "queued" &&
          entry.text === "Later, with a file." &&
          entry.attachments.length === 1
        );
      })),
    said(edited),
  );
  report(
    "its box is empty and the draft untouched",
    box.attachments.get().length === 0 && thread.draft.get() === "my own thought",
  );
  const kept = queued();
  const again = await thread.editQueued(id, "Later, without.", []);
  report(
    "and gives it back",
    kept?.kind === "queued" &&
      again.ok &&
      (await until(thread, () => {
        const entry = queued();
        return entry?.kind === "queued" && entry.attachments.length === 0;
      })),
    said(again),
  );
  await thread.interrupt();
  report(
    "after a stop it says what could go on",
    await until(thread, (value) => value.resumable !== null),
    thread.get().resumable,
  );
  const resumed = await thread.resume();
  report(
    "and goes on",
    resumed.ok && (await until(thread, (value) => value.running)),
    said(resumed),
  );
  thread.draft.set("");
  await thread.interrupt();
  thread.close();
}

export const work = { files, git, terminals, agents };
