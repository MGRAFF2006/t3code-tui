/** Two machines: a link from one to the other, and a thread that moves over it. Needs a second server on 7611 with its home in ~/srv/data2. */
// oxlint-disable effecttsgo/node-builtin-import -- asks the second server for codes as `t3 pair` does
import * as NodeChildProcess from "node:child_process";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { AuthAdministrativeClientScopes } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { pause, replay, report, until } from "./probe-tools.ts";
import type { Project, T3Client } from "./types.ts";

const SECOND = "http://127.0.0.1:7611";
const home = NodeOS.homedir();
const said = (value: object) => ("message" in value ? String(value.message) : "");

function code(serverSource: string): string {
  const scopes = AuthAdministrativeClientScopes.flatMap((scope) => ["--scope", scope]);
  const answer = NodeChildProcess.execFileSync(
    "node",
    [
      NodePath.join(serverSource, "src/bin.ts"),
      "auth",
      "pairing",
      "create",
      "--base-dir",
      NodePath.join(home, "srv/data2"),
      "--json",
      ...scopes,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
  return String(
    (JSON.parse(answer.slice(answer.indexOf("{"))) as { credential: string }).credential,
  );
}

/** A command ran on the second machine; its output is read through the link of the first. */
async function linkedOutput(
  client: T3Client,
  first: EnvironmentId,
  second: EnvironmentId,
  projectId: Project["id"],
) {
  const ran = await client.startThread({
    environmentId: second,
    projectId,
    text: "Run something with output.",
    model: replay("command-output"),
    workspace: { kind: "project" },
  });
  if (!ran.ok) return report("a command on the other machine", false, ran);
  const there = client.open(ran.ref);
  await until(there, ({ running }) => running, 20_000);
  await until(there, ({ running, loading }) => !loading && !running, 90_000);
  there.close();
  const linked = client.openLinked(first, ran.ref);
  await until(linked, ({ entries, loading }) => !loading && entries.length > 1, 20_000);
  for (const kind of ["fold", "work"]) {
    for (const entry of linked.get().entries)
      if (entry.kind === kind && "open" in entry && !entry.open) linked.toggle(entry.key);
    await pause(500);
  }
  const steps = linked.get().entries.filter((entry) => entry.kind === "tool");
  const outputs = await Promise.all(steps.map(({ key }) => linked.detail(key)));
  report(
    "steps of a linked thread show their output",
    // The first line is only what was called.
    outputs.length > 0 && outputs.every((output) => output?.includes("\n") === true),
    { steps: steps.length, output: outputs.map((output) => output?.slice(-80)) },
  );
  linked.close();
}

async function links(client: T3Client) {
  const source = process.argv[5] ?? "";
  const first = client.overview.get().hosts[0]!.environmentId;
  const paired = await client.pair(`${SECOND}/pair#token=${code(source)}`);
  report(
    "a second machine",
    paired.ok &&
      (await until(
        client.overview,
        ({ hosts }) => hosts.length === 2 && hosts.every(({ phase }) => phase === "connected"),
      )),
    paired,
  );
  const second = client.overview
    .get()
    .hosts.find(({ environmentId }) => environmentId !== first)!.environmentId;

  const view = client.machineLinks(first);
  report(
    "the links of a machine",
    await until(view, ({ loading }) => !loading, 20_000),
    view.get(),
  );
  for (const link of view.get().links) await view.unlink(link.environmentId);
  const direct = await view.link({ environmentId: second }, "approval-required");
  report("a machine only reached here needs a code", !direct.ok, said(direct));
  const wrong = await view.link({ address: SECOND, code: "WRONG-CODE" }, "approval-required");
  report("a wrong code", !wrong.ok, said(wrong));
  const none = await view.link({ address: "http://127.0.0.1:9", code: "X" }, "approval-required");
  report("nobody there", !none.ok, said(none));
  const linked = await view.link({ address: SECOND, code: code(source) }, "approval-required");
  report("a link", linked.ok && (await until(view, (value) => value.links.length === 1, 20_000)), {
    said: said(linked),
    state: view.get(),
  });

  const folder = NodePath.join(home, "t/data-proj");
  const from = await client.addProject(first, NodePath.join(folder, "probe-repo"));
  const to = await client.addProject(second, NodePath.join(folder, "second"));
  report("a project on both", from.ok && to.ok, { from, to });
  if (!from.ok) return;
  const started = await client.startThread({
    environmentId: first,
    projectId: from.projectId,
    text: "Move me.",
    model: replay("multi-turn"),
    workspace: { kind: "project" },
  });
  if (!started.ok) return report("a thread to move", false, started);
  const thread = client.open(started.ref);
  await until(thread, (value) => value.running, 20_000);
  const busy = await client.handOffTargets(started.ref);
  report("not while it works", !busy.ok, said(busy));
  await until(thread, (value) => !value.loading && !value.running, 60_000);
  await pause(1_000);
  const targets = await client.handOffTargets(started.ref);
  report("where it can go", targets.ok && targets.targets.length === 1, targets);
  if (!targets.ok) return;
  const target = targets.targets[0]!;
  const moved = await client.handOff(
    started.ref,
    target.environmentId,
    target.projects?.find(({ path }) => path.endsWith("second"))?.id,
  );
  report("moves", moved.ok, said(moved));
  report(
    "and has arrived",
    (await until(
      thread,
      ({ handOff }) => handOff?.state === "moved" || handOff?.state === "failed",
      60_000,
    )) && thread.get().handOff?.state === "moved",
    thread.get().handOff,
  );
  const ref = thread.get().handOff?.ref;
  if (ref) {
    const there = client.open(ref);
    report(
      "with its conversation",
      await until(
        there,
        ({ entries }) =>
          entries.some((entry) => entry.kind === "message" && entry.text === "Move me."),
        20_000,
      ),
      there.get().entries.map(({ kind }) => kind),
    );
    const { handOff } = there.get();
    if (handOff?.state === "limited") {
      const taken = await client.takeOver(ref);
      report(
        "taken over",
        taken.ok && (await until(there, (value) => value.handOff === null)),
        said(taken),
      );
    } else report("belongs to this person at once", handOff === null, handOff);
    there.close();

    const linkedThread = client.openLinked(first, ref);
    report(
      "read through the link",
      await until(
        linkedThread,
        ({ entries, loading }) =>
          !loading &&
          entries.some((entry) => entry.kind === "message" && entry.text === "Move me."),
        20_000,
      ),
      {
        ...linkedThread.get(),
        entries: linkedThread.get().entries.map(({ kind }) => kind),
      },
    );
    linkedThread.close();
    if (to.ok) await linkedOutput(client, first, second, to.projectId);
    const lost = client.openLinked(first, { ...ref, threadId: "nothing" as never });
    report(
      "a thread that is not there says so",
      await until(lost, ({ problem }) => problem !== null, 20_000),
      lost.get().problem,
    );
    lost.close();
  }
  const again = await client.handOffTargets(started.ref);
  report("not twice", !again.ok, said(again));
  thread.close();
  const gone = await view.unlink(second);
  report(
    "unlinked",
    gone.ok && (await until(view, (value) => value.links.length === 0, 20_000)),
    said(gone),
  );
  view.close();
  report("forgotten", (await client.forget(second)).ok);
}

/** Two folders with the same remote are one repository, wherever they are. */
async function placing(client: T3Client) {
  const source = process.argv[5] ?? "";
  const first = client.overview.get().hosts[0]!.environmentId;
  const paired = await client.pair(`${SECOND}/pair#token=${code(source)}`);
  await until(
    client.overview,
    ({ hosts }) => hosts.length === 2 && hosts.every(({ phase }) => phase === "connected"),
  );
  const second = client.overview
    .get()
    .hosts.find(({ environmentId }) => environmentId !== first)!.environmentId;
  const folders = ["placed-one", "placed-two"].map((name) =>
    NodePath.join(home, "t/data-proj", name),
  );
  for (const folder of folders)
    NodeChildProcess.execFileSync("bash", [
      "-c",
      `rm -rf ${folder}; git init -q ${folder}; cd ${folder}; git remote add origin https://github.com/example/placed.git; git -c user.name=a -c user.email=a@b commit -q --allow-empty -m one`,
    ]);
  const [one, two] = await Promise.all([
    client.addProject(first, folders[0]!),
    client.addProject(second, folders[1]!),
  ]);
  if (!one.ok || !two.ok) return report("a repository on both", false, { paired, one, two });
  await until(
    client.overview,
    ({ projects }) =>
      projects.filter(({ id }) => id === one.projectId || id === two.projectId).length === 2,
  );
  await pause(3_000);
  const from = { environmentId: first, projectId: one.projectId };
  report("two machines", await until(client.placement, ({ machines }) => machines.length === 2), [
    client.placement.get(),
  ]);
  report("off, it stays", (await client.placeThread(from, null)) === null);
  const on = await client.setPlacement({
    on: true,
    weights: { [first]: "less", [second]: "prefer" },
  });
  report("on", on.ok && (await until(client.placement, (value) => value.on)), said(on));
  const placed = await client.placeThread(from, replay("multi-turn"));
  report("goes to the preferred one", placed?.projectId === two.projectId, placed);
  const nobody = await client.placeThread(from, {
    instanceId: "nobody-has-this" as never,
    model: "x",
  });
  report("not without its agent", nobody === null, nobody);
  await client.setPlacement({ weights: { [second]: "manual" } });
  report("not to a manual one", (await client.placeThread(from, null)) === null);
  await client.setPlacement({ on: false, weights: { [first]: "normal", [second]: "normal" } });

  const list = client.machines();
  const sharing = () =>
    list.get().machines.find(({ environmentId }) => environmentId === second)?.pullRequests;
  report("nothing is shared", await until(list, () => sharing()?.allowed === "off"), sharing());
  const act = await client.setPullRequestSharing(second, "act");
  report("read and act", act.ok && (await until(list, () => sharing()?.allowed === "act")), [
    said(act),
    sharing(),
  ]);
  const off = await client.setPullRequestSharing(second, "off");
  report("and off", off.ok && (await until(list, () => sharing()?.allowed === "off")), said(off));
  list.close();
  report("forgotten", (await client.forget(second)).ok);
}

export const between = { links, placing };
