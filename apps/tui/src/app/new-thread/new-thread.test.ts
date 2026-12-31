import * as NodeOS from "node:os";
import { expect, it } from "vite-plus/test";
import { createFakeClient } from "../../client/fake.ts";
import { createSignal } from "../../client/signal.ts";
import { connectAtStart, firstThread } from "../connect/start.ts";
import { loadPieces } from "../conversation/pieces.ts";
import { createTestApp } from "../testing.ts";
import { keepBegun } from "./kept.ts";

const started = (test: ReturnType<typeof createTestApp>) => {
  const ref = test.app.page().thread?.();
  if (!ref) throw new Error("No thread was opened.");
  return test.client.open(ref).get().settings;
};

it("brings back the text of a new thread with every choice, and starts with exactly those", async () => {
  const first = createTestApp();
  await first.play("<ctrl+n>", "<ctrl+o>sonnet<enter>", "<ctrl+o>supervised<enter>");
  await first.play("<ctrl+o>new worktree from fix<enter>", "<ctrl+o>mode plan<enter>", "Fix it");
  await first.play("<ctrl+q>");
  first.app.stop();

  const test = createTestApp({ file: first.file });
  await test.play("<ctrl+n>");
  const text = test.screen.text();
  expect(text).toContain("❯ Fix it");
  expect(text).toMatch(/Workspace +New worktree +from fix\/golden-score/u);
  expect(text).toMatch(/Model +Claude Sonnet/u);
  expect(text).toMatch(/Permissions +Supervised/u);
  expect(text).toMatch(/Mode +Plan/u);
  await test.play("<enter>");
  expect(started(test)).toMatchObject({
    model: { model: expect.stringContaining("sonnet") },
    runtimeMode: "approval-required",
    interactionMode: "plan",
  });
  // What was sent does not come back.
  await test.play("<escape><escape><ctrl+n>");
  expect(test.screen.text()).not.toContain("Fix it");
});

it("does not start with another model or a wider permission when what was chosen is gone", async () => {
  const test = createTestApp();
  const project = test.app.overview().projects[0]!;
  keepBegun(test.app, {
    environmentId: project.environmentId,
    projectId: project.id,
    text: "Fix it",
    model: { ...test.app.overview().threads[0]!.model, model: "claude-opus-4" },
    several: [],
    ownPermissions: "auto",
    mode: "default",
    workspace: null,
  });
  await test.play("<ctrl+n>");
  expect(test.screen.text()).toMatch(/Model +claude-opus-4 +is not there any more/u);
  await test.play("<enter>");
  expect(test.app.page().key).toBe("new-thread");
  await test.play("<ctrl+o>opus<enter>");
  expect(test.screen.text()).toContain("Auto-accept edits");
  await test.play("<enter>");
  expect(started(test).runtimeMode).toBe("auto-accept-edits");
});

it("begins as the project is set, wherever somebody comes from and whatever was stored before", async () => {
  const client = createFakeClient();
  const { hosts, projects } = client.overview.get();
  const [asks, free] = ["homelab-dev", "laptop"].map(
    (name) => hosts.find(({ label }) => label === name)!.environmentId,
  );
  client.fake.reconnect(free!);
  const defaults = new Map(
    [asks!, free!].map((id) => [
      id,
      createSignal({
        runtimeMode: id === asks ? ("approval-required" as const) : ("full-access" as const),
        runtimeModeFrom: "machine" as const,
        workspace: "project" as const,
      }),
    ]),
  );
  client.newThreadDefaults = (environmentId) => defaults.get(environmentId)!;
  for (const { ref } of client.overview.get().threads) {
    const handle = client.open(ref);
    await handle.setRuntimeMode("full-access");
    handle.close();
  }
  const own = projects.find(({ environmentId }) => environmentId === asks)!;
  const [toFree, toOwn] = ["laptop", "homelab-dev"].map((name) => `<ctrl+o>project ${name}<enter>`);
  const test = createTestApp({ client, size: [120, 40] });
  const shown = (app = test) => /Permissions +(\S+(?: \S+)*?) {2}/u.exec(app.screen.text())?.[1];

  // From a thread with full access in the same project, there and back, without a text and with one.
  await test.play("<ctrl+k>golden<enter>", "<ctrl+n>");
  expect(shown()).toBe("Supervised");
  await test.play(toFree!);
  expect(shown()).toBe("Full access");
  await test.play(toOwn!);
  expect(shown()).toBe("Supervised");
  await test.play("Fix it", toFree!, "<ctrl+o>full access<enter>", toOwn!);
  expect(shown()).toBe("Supervised");

  // What somebody chooses for this project holds for it, also after a restart.
  await test.play("<ctrl+o>auto-accept<enter>", "<ctrl+q>");
  test.app.stop();
  const next = createTestApp({ client, file: test.file, size: [120, 40] });
  await next.play("<ctrl+k>golden<enter>", "<ctrl+n>");
  expect(next.screen.text()).toContain("❯ Fix it");
  expect(shown(next)).toBe("Auto-accept edits");
  next.app.stop();

  // 0.2.3 stored what came along like something that was chosen.
  const old = { environmentId: own.environmentId, projectId: own.id, text: "Old text" };
  const rest = { model: null, several: [], mode: "default", workspace: null };
  next.file.kept.write(
    "new-threads",
    JSON.stringify([{ ...old, ...rest, permissions: "full-access" }]),
  );
  const last = createTestApp({ client, file: next.file, size: [120, 40] });
  await last.play("<ctrl+k>golden<enter>", "<ctrl+n>");
  expect(last.screen.text()).toContain("❯ Old text");
  expect(shown(last)).toBe("Supervised");
  await last.play("<enter>");
  expect(started(last).runtimeMode).toBe("approval-required");
});

it("says what the project's permission is", async () => {
  const test = createTestApp();
  await test.play("<ctrl+n>");
  expect(test.screen.text()).toMatch(/Permissions +Full access +from the project/u);
});

it("leads to a first project, beginning with the folder the program was started in", async () => {
  const client = createFakeClient();
  for (const { environmentId, id } of client.overview.get().projects)
    await client.removeProject(environmentId, id, { threads: "delete" });
  const older = createSignal({ ...client.older.get(), count: 0 });
  const test = createTestApp({
    client: { ...client, older },
    folder: "/home/mathis/Projects/homelab",
  });
  firstThread(test.app);
  await test.pass(0);
  const text = test.screen.text();
  expect(text).toContain("Add a project first");
  expect(text).toMatch(/1 +Use .*homelab +the folder you started in/u);
  expect(text).not.toContain("Loading");
  await test.play("<enter>");
  expect(test.screen.text()).toMatch(/Project +homelab/u);
  await test.play("Look around<enter>");
  expect(test.app.page().places()).toContain("conversation");
});

it("offers no whole home folder as a project", async () => {
  const client = createFakeClient();
  for (const { environmentId, id } of client.overview.get().projects)
    await client.removeProject(environmentId, id, { threads: "delete" });
  const test = createTestApp({ client, folder: NodeOS.homedir() });
  await test.play("<ctrl+n>");
  expect(test.screen.text()).toContain("Add another one");
  expect(test.screen.text()).not.toContain("the folder you started in");
});

it.each([
  {
    where: "the folder of a project",
    folder: "/home/mathis/Projects/judo-club-site",
    row: /Project +judo-club-site/u,
  },
  {
    where: "a folder below it",
    folder: "/home/mathis/Projects/judo-club-site/src/pages",
    row: /Project +judo-club-site/u,
  },
  {
    where: "a worktree of a thread",
    folder: "/home/mathis/.t3/worktrees/scoreboard/penalty-keys/src",
    row: /Project +scoreboard +on homelab-dev, the worktree you/u,
  },
])("begins with the project of $where", async ({ folder, row }) => {
  const client = createFakeClient();
  const worktree = "/home/mathis/.t3/worktrees/scoreboard/penalty-keys";
  const overview = createSignal({
    ...client.overview.get(),
    threads: client.overview
      .get()
      .threads.map((each) =>
        each.title.startsWith("Add keyboard") ? { ...each, worktree } : each,
      ),
  });
  const test = createTestApp({ client: { ...client, overview }, folder });
  await test.play("<end><ctrl+n>");
  expect(test.screen.text()).toMatch(row);
});

it("starts on the machine with more room once that is switched on", async () => {
  const client = createFakeClient();
  const [here] = client.overview.get().hosts;
  const own = client.overview
    .get()
    .projects.find(({ environmentId }) => environmentId === here!.environmentId)!;
  const other = client.overview
    .get()
    .projects.find(({ environmentId }) => environmentId !== here!.environmentId)!;
  await client.updateProject(other.environmentId, other.id, { title: own.title });
  client.fake.reconnect(other.environmentId);
  const test = createTestApp({ client, folder: own.path, size: [110, 40] });
  const startedOn = () => test.app.page().thread?.()?.environmentId;
  // Two projects of one name say which folder they are.
  await test.play("<ctrl+k>projects<enter>");
  expect(test.screen.text().match(/scoreboard +~\/Projects\/\w+/gu)?.length).toBe(2);
  await test.play("<escape>");
  await client.setPlacement({ on: true });
  await test.play("<ctrl+n>");
  expect(test.screen.text()).toContain("On the machine with the most free room.");
  await test.play("Look at the clock<enter>");
  expect(startedOn()).toBe(other.environmentId);
  expect(client.newDraft(own.environmentId, own.id).get()).toBe("");
  expect(client.newDraft(other.environmentId, other.id).get()).toBe("");
});

it("offers files, skills and commands of the chosen project and model, also for a new worktree", async () => {
  const client = createFakeClient();
  const asked: Array<string> = [];
  const starts: Array<string> = [];
  const test = createTestApp({
    client: {
      ...client,
      suggest: (target) => {
        if ("projectId" in target) asked.push(`${target.projectId} ${target.model.model}`);
        return client.suggest(target);
      },
      startThread: (input) => {
        starts.push(input.text);
        return client.startThread(input);
      },
    },
  });
  await loadPieces();
  await test.play("<ctrl+n>", "<ctrl+o>new worktree from fix<enter>", "/comp");
  await test.pass(400);
  // There is nothing to shorten yet.
  expect(test.screen.text()).not.toContain("Shortens the conversation");
  await test.play("<ctrl+u>", "look at @timer");
  await test.pass(400);
  expect(test.screen.row(23)).toContain("Enter take");
  await test.play("<enter>");
  expect(test.screen.text()).toContain("❯ look at @src/timer/timer");
  const before = asked.length;
  await test.play("<ctrl+o>sonnet<enter>", "and @READ");
  await test.pass(400);
  expect(asked.length).toBeGreaterThan(before);
  expect(asked.at(-1)).toContain("sonnet");
  // Esc closes the list and keeps the page.
  await test.play("<escape>");
  expect(test.screen.row(0)).toContain("New thread");
  await test.play("<enter>");
  await test.pass(400);
  // From the top of the project, so it is the same file in the worktree.
  expect(starts.at(-1)).toMatch(/^look at \[timer\S*\]\(src\/timer\/timer\S*\) and @READ$/u);
});

it("plans with /plan from the first message on", async () => {
  const test = createTestApp();
  await test.play("<ctrl+n>", "/plan", "<enter>");
  await test.pass(400);
  expect(test.screen.text()).toMatch(/Mode +Plan/u);
  await test.play("/build", "<enter>");
  expect(test.screen.text()).not.toMatch(/Mode +Plan/u);
  await test.play("/plan Look at the clock", "<enter>");
  await test.pass(400);
  expect(started(test).interactionMode).toBe("plan");
  expect(test.screen.text()).toContain("❯ Look at the clock");
});

it("starts by itself when the settings come late, with nothing else than what stood there", async () => {
  const client = createFakeClient();
  const { environmentId, id } = client.overview.get().projects[0]!;
  const usual = client.newThreadDefaults(environmentId, id).get()!;
  const known = createSignal<typeof usual | null>(null);
  const late = {
    ...client,
    newThreadDefaults: () => known,
  };
  const test = createTestApp({ client: late, size: [100, 30] });
  const last = () => test.screen.row(29);
  const write = async () => {
    known.set(null);
    await test.play("<ctrl+n>Fix it<enter>");
    expect(test.screen.text()).toContain("Starts as soon as the settings of");
    expect(test.app.page().key).toBe("new-thread");
  };
  await write();
  known.set(usual);
  await test.pass(0);
  expect(test.app.page().thread?.()).toBeDefined();

  // Any key takes it back, and Esc does no more than that.
  await test.play("<escape><escape>");
  await write();
  await test.play("<escape>");
  expect(last()).toContain("Not started");
  known.set(usual);
  await test.pass(0);
  expect(test.app.page().key).toBe("new-thread");
  expect(test.screen.text()).toContain("❯ Fix it");

  // Something else than what stood there is shown first.
  await test.play("<ctrl+u>");
  await write();
  known.set({ ...usual, workspace: "worktree" });
  await test.pass(0);
  expect(last()).toContain("Not started. The workspace is another one now.");
  expect(test.screen.text()).toMatch(/Workspace +New worktree/u);
  expect(test.app.page().key).toBe("new-thread");

  await test.play("<ctrl+u>");
  await write();
  await test.pass(10_000);
  expect(last()).toContain("did not come. Your text stays here.");
  expect(test.screen.text()).toContain("❯ Fix it");
});

/** The very first start: no machine is known until the search ends, and its threads come after that. */
const firstStart = () => {
  const client = createFakeClient();
  const all = client.overview.get();
  const overview = createSignal({
    ...all,
    hosts: [] as typeof all.hosts,
    projects: [] as typeof all.projects,
    threads: [] as typeof all.threads,
  });
  let end = (_: { ok: true } | { ok: false; message: string }) => {};
  const connectLocal = () => new Promise<any>((resolve) => (end = resolve));
  const test = createTestApp({ client: { ...client, overview, connectLocal }, size: [100, 30] });
  void connectAtStart(test.app, null);
  return {
    test,
    ends: async (how: Parameters<typeof end>[0]) => {
      end(how);
      await test.pass(0);
    },
    comes: async (more: Partial<typeof all> = {}) => {
      overview.set({ ...all, ...more });
      await test.pass(0);
    },
  };
};

it("takes a text before any machine is known, and starts it only where the person can see", async () => {
  const { test, ends, comes } = firstStart();
  await test.play("<ctrl+n>Fix the s and z<enter>");
  expect(test.screen.text()).toContain("looking for T3 Code on this computer");
  expect(test.screen.text()).toContain("Starts as soon as");
  await comes();
  await ends({ ok: true });
  expect(test.app.page().key).toBe("new-thread");
  expect(test.screen.text()).toContain("❯ Fix the s and z");
  expect(test.screen.row(29)).toContain("Not started yet. Enter starts it in");
  await test.play("<enter>");
  await test.pass(0);
  expect(test.app.page().thread?.()).toBeDefined();
});

it("leads from there to connecting when nothing is found, and keeps the text for when something is", async () => {
  const { test, ends, comes } = firstStart();
  await test.play("<ctrl+n>Fix it");
  await ends({ ok: false, message: "T3 Code does not run here." });
  expect(test.app.page().key).toBe("new-thread");
  expect(test.screen.text()).toContain("T3 Code is not connected, Enter leads there");
  await test.play("<enter>");
  expect(test.app.page().key).toBe("connect");
  expect(test.screen.text()).toContain("T3 Code does not run here.");
  await test.play("<escape><escape>");
  await comes();
  await test.play("<ctrl+n>");
  expect(test.screen.text()).toContain("❯ Fix it");
  expect(test.screen.text()).toMatch(/Project +\S/u);
});

it("does nothing to a row with letters that were typed before there were rows", async () => {
  const { test, ends, comes } = firstStart();
  await test.pass(2_100);
  await test.play("ru");
  await comes();
  await ends({ ok: true });
  const before = test.app.overview().threads.map(({ key, shelf, pinned }) => [key, shelf, pinned]);
  await test.play("xszr");
  expect(test.app.isFree()).toBe(true);
  expect(test.app.overview().threads.map(({ key, shelf, pinned }) => [key, shelf, pinned])).toEqual(
    before,
  );
  await test.pass(600);
  await test.play("r");
  expect(test.app.isFree()).toBe(false);
});

it("names the machine it starts on, also when there is only one", async () => {
  const client = createFakeClient();
  const all = client.overview.get();
  const { environmentId, label } = all.hosts[0]!;
  const overview = createSignal({
    ...all,
    hosts: all.hosts.slice(0, 1),
    projects: all.projects.filter((project) => project.environmentId === environmentId),
    threads: all.threads.filter(({ ref }) => ref.environmentId === environmentId),
  });
  const test = createTestApp({ client: { ...client, overview }, size: [80, 24] });
  await test.play("<ctrl+n>");
  expect(test.screen.text()).toMatch(new RegExp(`Project +\\S+ +on ${label}, `, "u"));
});

it("brings back what was written for a project on another machine, or says where it waits", async () => {
  const client = createFakeClient();
  const laptop = client.overview.get().projects.find(({ title }) => title === "homelab")!;
  client.fake.reconnect(laptop.environmentId);
  const test = createTestApp({ client, size: [120, 40] });
  await test.play("/golden<enter>", "<ctrl+n>", "Look at the backups");
  await test.play("<ctrl+o>project laptop<enter>");
  expect(test.screen.text()).toMatch(/Project +homelab +on laptop/u);
  await test.play("<escape>", "<ctrl+n>");
  expect(test.screen.text()).toMatch(/Project +homelab +on laptop/u);
  expect(test.screen.text()).toContain("❯ Look at the backups");
  // From another thread the page is about that one's project.
  await test.play("<escape><escape><escape>", "/penalty<enter>", "<ctrl+n>");
  expect(test.screen.text()).toMatch(/Project +scoreboard/u);
  expect(test.screen.text()).toMatch(
    /Not sent +“Look at the.*” +in homelab on laptop, \^O leads there/u,
  );
  // A text that goes along does not write over the one that waits there.
  await test.play("Second", "<ctrl+o>project laptop<enter>");
  expect(test.screen.text()).toMatch(/❯ Look at the backups\n.*│ +Second/u);
  expect(test.screen.text()).toContain(
    "What you wrote here before stands above it. ^Z parts them.",
  );
  // Parted, each of them stays: one is sent, the other one waits for the next thread.
  await test.play("<ctrl+z>");
  expect(test.screen.text()).toContain("❯ Second");
  await test.play("<enter>");
  await test.pass(500);
  expect(test.app.target()?.title).toContain("Second");
  await test.play("<ctrl+n>");
  expect(test.screen.text()).toContain("❯ Look at the backups");
  expect(test.screen.text()).not.toMatch(/│ +Second/u);
});

it("finds projects by their machine, and begins with the machine one comes from", async () => {
  const client = createFakeClient();
  const { projects } = client.overview.get();
  const laptop = projects.find(({ title }) => title === "homelab")!;
  await client.updateProject(laptop.environmentId, laptop.id, { title: "scoreboard" });
  client.fake.reconnect(laptop.environmentId);
  const test = createTestApp({ client, size: [120, 40] });
  const machines = () =>
    [...test.screen.text().matchAll(/scoreboard +~\S+ +(\S+)/gu)].map(([, name]) => name);
  await test.play("/restore<enter>", "<ctrl+n>", "<ctrl+o>scoreb");
  expect(machines()).toEqual(["laptop", "homelab-dev"]);
  await test.play("<escape><escape><escape><escape>", "/penalty<enter>", "<ctrl+n>");
  await test.play("<ctrl+o>scoreb");
  expect(machines()).toEqual(["homelab-dev", "laptop"]);
});
