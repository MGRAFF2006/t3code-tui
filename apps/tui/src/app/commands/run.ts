/** `list`, `new`, `send` and `run`: one thing without a screen, for scripts, status bars and keys of the desktop. */
// oxlint-disable effecttsgo/global-date, effecttsgo/extends-native-error -- outside of any Effect runtime
import type { T3Client, Project, Signal, ThreadRow } from "../../client/types.ts";
import { padded } from "../../ui/blocks/text.ts";
import { measure } from "../../ui/text/cells.ts";
import { clean } from "../../ui/text/clean.ts";
import type { Command } from "../arguments.ts";
import { projectOfFolder } from "../new-thread/project.ts";
import { findThread } from "../open-thread.ts";
import { stateOf, waiting } from "../threads/state.ts";
import { COMMAND } from "../../name.ts";

export interface Surroundings {
  readonly client: T3Client;
  readonly folder: string;
  /** What a program reads. */
  readonly print: (line: string) => void;
  /** What a person reads. */
  readonly tell: (line: string) => void;
  readonly input: () => Promise<string>;
  readonly later: (milliseconds: number, run: () => void) => () => void;
}

const PATIENCE_MS = 12_000;
/** For the other machines once the first one is there. One that sleeps must not hold up a status bar each time. */
const OTHERS_MS = 3_000;

/** Resolves to false when it takes too long. */
function until<A>(
  { later }: Surroundings,
  signal: Signal<A>,
  is: (now: A) => boolean,
  patience = PATIENCE_MS,
): Promise<boolean> {
  return new Promise((resolve) => {
    let stop = () => {};
    let cancel = () => {};
    const end = (found: boolean) => {
      stop();
      cancel();
      resolve(found);
    };
    if (is(signal.get())) return end(true);
    stop = signal.subscribe(() => is(signal.get()) && end(true));
    cancel = later(patience, () => end(false));
  });
}

class Refused extends Error {}
const refuse = (why: string): never => {
  throw new Refused(why);
};

/** The one that is meant by its ID or its name. */
function one<A>(
  all: ReadonlyArray<A>,
  wanted: string,
  names: (each: A) => ReadonlyArray<string>,
  what: string,
): A {
  const exact = all.filter((each) => names(each).includes(wanted));
  const small = wanted.toLowerCase();
  const found =
    exact.length > 0
      ? exact
      : all.filter((each) => names(each).some((name) => name.toLowerCase() === small));
  if (found.length > 1)
    return refuse(
      `There are ${found.length} ${what}s called ${clean(wanted)}. Use one of these: ${found.map((each) => names(each)[0]).join(", ")}`,
    );
  return found[0] ?? refuse(`No connected machine has a ${what} called ${clean(wanted)}.`);
}

async function connect(around: Surroundings): Promise<void> {
  const { client } = around;
  const local = await client.connectLocal();
  if (client.overview.get().hosts.length === 0)
    refuse(local.ok ? "No machine is connected." : local.message);
  const { overview } = client;
  await until(around, overview, ({ hosts }) => hosts.some(({ phase }) => phase === "connected"));
  await until(around, overview, ({ freshness }) => freshness === "live", OTHERS_MS);
  const { hosts, problem } = client.overview.get();
  if (!hosts.some(({ phase }) => phase === "connected"))
    refuse(problem ?? hosts[0]?.problem ?? "No machine answers.");
}

function list({ client, print, tell }: Surroundings, json: boolean): void {
  const overview = client.overview.get();
  const away = new Set<string>(
    overview.hosts.filter(({ phase }) => phase !== "connected").map((host) => host.environmentId),
  );
  // An old state must not look like the present one.
  for (const { environmentId, label } of overview.hosts)
    if (away.has(environmentId))
      tell(`${clean(label)} does not answer. Its threads are as last known.`);
  const needs = new Set(waiting(overview));
  const rows = overview.threads.filter(({ shelf }) => shelf === "active");
  if (json)
    return print(
      JSON.stringify(
        rows.map((row) => ({
          id: row.ref.threadId,
          title: row.title,
          project: row.projectTitle,
          machine: row.hostLabel,
          connected: !away.has(row.ref.environmentId),
          state: stateOf(row, overview).words,
          needsYou: needs.has(row),
          branch: row.branch,
          updatedAt: new Date(row.updatedAt).toISOString(),
        })),
        null,
        2,
      ),
    );
  const cells = rows.map((row) =>
    [stateOf(row, overview).words, row.title, row.projectTitle, row.hostLabel].map(clean),
  );
  const widths = [0, 1, 2, 3].map((column) =>
    Math.max(0, ...cells.map((cell) => measure(cell[column]!))),
  );
  rows.forEach((row, index) =>
    print(
      [
        ...cells[index]!.map((cell, column) => padded(cell, widths[column]!)),
        row.ref.threadId,
      ].join("  "),
    ),
  );
}

/** Of this computer first: another machine can have a folder of the same name. */
function projectHere({ client, folder }: Surroundings) {
  const { hosts, projects, threads } = client.overview.get();
  const local = hosts.find((host) => host.local)?.environmentId;
  return projectOfFolder(
    {
      projects: projects.filter(({ environmentId }) => environmentId === local),
      threads: threads.filter(({ ref }) => ref.environmentId === local),
    },
    folder,
  );
}

async function start(around: Surroundings, wanted: string | null, text: string): Promise<void> {
  const { client, folder, print, tell } = around;
  const { hosts, projects } = client.overview.get();
  const isThere = ({ environmentId }: Project) =>
    hosts.some((host) => host.environmentId === environmentId && host.phase === "connected");
  const { project, workspace } =
    wanted === null
      ? (projectHere(around) ??
        refuse(
          `${clean(folder)} belongs to no project. Add it with \`${COMMAND} .\`, or name a project with --in.`,
        ))
      : {
          project: one(
            projects.filter((each) => !each.archived && isThere(each)),
            wanted,
            ({ id, title, path }) => [id, path, title],
            "project",
          ),
          workspace: null,
        };
  if (!isThere(project)) refuse("This machine does not answer.");
  const { environmentId, id: projectId } = project;
  const defaults = client.newThreadDefaults(environmentId, projectId);
  if (!(await until(around, defaults, (now) => now !== null)))
    refuse("The settings of the machine did not arrive. Nothing was started.");
  const ownWorktree =
    defaults.get()?.workspace === "worktree" && project.repository !== false && !project.scratch;
  if (ownWorktree) {
    const layout = await client.layoutCommands(environmentId, projectId);
    if (!layout.ok) return refuse(layout.message);
    if (layout.commands.some(({ approved }) => !approved))
      refuse(
        `${clean(project.title)} wants to run commands for its worktrees, which nobody has read yet. Start one thread there in ${COMMAND} to approve them.`,
      );
  }
  const started = await client.startThread({
    environmentId,
    projectId,
    text,
    model: null,
    workspace:
      workspace ??
      (ownWorktree ? { kind: "worktree", base: null, fromOrigin: null } : { kind: "project" }),
  });
  if (!started.ok) return refuse(started.message);
  const machine = hosts.find((host) => host.environmentId === environmentId)?.label ?? "";
  if (started.state === "waiting")
    tell(`It is kept and starts in ${project.title} once ${machine} answers and ${COMMAND} runs.`);
  else tell(`Started in ${clean(project.title)} on ${clean(machine)}.`);
  print(started.ref.threadId);
}

async function send(around: Surroundings, wanted: string, text: string): Promise<void> {
  const { client, tell } = around;
  const row: ThreadRow =
    findThread(client.overview.get(), wanted) ??
    one(client.overview.get().threads, wanted, ({ ref, title }) => [ref.threadId, title], "thread");
  const thread = client.open(row.ref);
  try {
    // Until then it is not known whether something runs there, and what a new message does to it.
    if (!(await until(around, thread, ({ freshness }) => freshness === "live")))
      refuse(`${clean(row.hostLabel)} does not answer. Nothing was sent.`);
    const sent = await thread.send(text, "send");
    if (!sent.ok) return refuse(sent.message);
    tell(
      sent.state === "waiting"
        ? `It is kept and goes to ${clean(row.title)} once ${clean(row.hostLabel)} answers and ${COMMAND} runs.`
        : sent.delivery === "queue"
          ? `It waits in ${clean(row.title)} until the agent is done.`
          : `Sent to ${clean(row.title)}.`,
    );
  } finally {
    thread.close();
  }
}

async function runTask(around: Surroundings, wanted: string): Promise<void> {
  const { client, tell } = around;
  const lists = client.overview
    .get()
    .hosts.filter(({ phase }) => phase === "connected")
    .map(({ environmentId, label }) => ({ label, tasks: client.scheduledTasks(environmentId) }));
  try {
    const arrived = await Promise.all(
      lists.map(({ tasks }) => until(around, tasks, ({ loading }) => !loading)),
    );
    const late = lists.filter((_, index) => !arrived[index]).map(({ label }) => clean(label));
    if (late.length > 0) tell(`The tasks of ${late.join(" and ")} did not arrive in time.`);
    const task = one(
      lists.flatMap(({ tasks }) => tasks.get().tasks.map((each) => ({ ...each, from: tasks }))),
      wanted,
      ({ id, title }) => [id, title],
      "scheduled task",
    );
    const ran = await task.from.runNow(task.id);
    if (!ran.ok) return refuse(ran.message);
    tell(`${clean(task.title)} runs in ${clean(task.projectTitle)}.`);
  } finally {
    for (const { tasks } of lists) tasks.close();
  }
}

/** The exit code: 0, or 1 after saying what did not work. */
export async function runCommand(command: Command, around: Surroundings): Promise<number> {
  try {
    const said = "text" in command ? (command.text ?? (await around.input())).trim() : "";
    if ("text" in command && said === "") refuse("There is no text.");
    void around.client.attend(false);
    await connect(around);
    if (command.name === "list") list(around, command.json);
    else if (command.name === "new") await start(around, command.project, said);
    else if (command.name === "send") await send(around, command.thread, said);
    else await runTask(around, command.task);
    return 0;
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    around.tell(error.message);
    return 1;
  }
}
