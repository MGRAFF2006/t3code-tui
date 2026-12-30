/** Scheduled tasks, workflows, and who may use a machine. */
// oxlint-disable effecttsgo/global-fetch -- a probe outside any Effect runtime
import { replay, report, until } from "./probe-tools.ts";
import type { T3Client } from "./types.ts";

const said = (value: object) => ("message" in value ? String(value.message) : "");
const here = (client: T3Client) =>
  client.overview.get().hosts.find(({ local }) => local)!.environmentId;

async function schedule(client: T3Client) {
  const environmentId = here(client);
  const project = client.overview.get().projects.find(({ scratch }) => !scratch)!;
  const list = client.scheduledTasks(environmentId);
  report("the scheduled tasks", await until(list, ({ loading }) => !loading), list.get());
  for (const task of list.get().tasks)
    if (task.title.startsWith("Probe")) await list.remove(task.id);
  const model = replay("multi-turn");
  const base = {
    title: "Probe task",
    prompt: "Say hello from the schedule.",
    projectId: project.id,
    thread: { kind: "continue", ref: null },
    steers: false,
    workspace: { kind: "project" },
    model,
    runtimeMode: "full-access",
    gate: null,
  } as const;
  const empty = await list.create({
    ...base,
    title: " ",
    schedule: { type: "interval", everyMs: 3_600_000 },
  });
  report("no task without a title", !empty.ok, said(empty));
  const made = await list.create({
    ...base,
    schedule: { type: "fixed_time", timeOfDay: "06:30", weekdays: [1, 2, 3, 4, 5] },
  });
  if (!made.ok) return report("a task", false, said(made));
  const task = () => list.get().tasks.find(({ id }) => id === made.id);
  report(
    "a task",
    (await until(list, () => task() !== undefined)) &&
      task()?.when === "Weekdays at 06:30" &&
      task()?.nextRunAt !== null,
    task(),
  );
  const changed = await list.change(made.id, {
    schedule: { type: "interval", everyMs: 5_400_000 },
    title: "Probe task, changed",
  });
  report(
    "changed",
    changed.ok &&
      (await until(
        list,
        () => task()?.when === "Every 1 hour 30 minutes" && task()?.title === "Probe task, changed",
      )),
    { said: said(changed), when: task()?.when },
  );
  report("the rest stayed", task()?.prompt === base.prompt && task()?.thread.kind === "continue");
  const paused = await list.pause(made.id, true);
  report(
    "paused",
    paused.ok && (await until(list, () => task()?.paused === true)),
    task()?.nextRunAt,
  );
  const ran = await list.runNow(made.id);
  report(
    "runs now all the same",
    ran.ok &&
      (await until(
        list,
        () => task()?.state === "succeeded" && task()?.lastThread !== null,
        60_000,
      )),
    { said: said(ran), state: task()?.state, thread: task()?.lastThread },
  );
  const ref = task()?.lastThread;
  if (ref)
    report(
      "in a thread of the list",
      await until(client.overview, ({ threads }) =>
        threads.some((row) => row.ref.threadId === ref.threadId),
      ),
    );

  const hook = await list.create({
    ...base,
    title: "Probe webhook",
    prompt: "Look: {{body.word}}",
    thread: { kind: "new" },
    workspace: { kind: "worktree", base: null, fromOrigin: false },
    schedule: { type: "webhook", signature: null, filters: [{ path: "body.word", op: "exists" }] },
  });
  if (!hook.ok) return report("a task with an address", false, said(hook));
  const web = () => list.get().tasks.find(({ id }) => id === hook.id);
  report("a task with an address", await until(list, () => web()?.webhook != null), {
    address: web()?.webhook?.address.replace(/[^/]+$/u, "…"),
    localOnly: web()?.webhook?.localOnly,
    workspace: web()?.workspace,
  });
  const post = (body: string) =>
    fetch(web()!.webhook!.address, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }).then(({ status }) => status);
  report("calling it", (await post('{"word":"judo"}')) < 300 && (await post('{"other":1}')) < 500);
  const old = web()!.webhook!.address;
  await until(list, () => web()?.state === "succeeded" || web()?.state === "running", 30_000);
  const requests = await list.deliveries(hook.id);
  report(
    "both requests are listed",
    requests.ok &&
      requests.deliveries.length === 2 &&
      requests.deliveries.some(({ ran: did }) => did) &&
      requests.deliveries.some(({ ran: did }) => !did),
    requests,
  );
  if (requests.ok && requests.deliveries[0]) {
    const one = await list.delivery(
      hook.id,
      requests.deliveries.find(({ ran: did }) => did)?.id ?? requests.deliveries[0].id,
    );
    report(
      "one with all it brought",
      one.ok &&
        one.delivery.body.includes("judo") &&
        one.delivery.prompt?.includes(">judo<") === true,
      one.ok ? one.delivery : one,
    );
  }
  const token = await list.newToken(hook.id);
  report(
    "a new token",
    token.ok && (await until(list, () => web()?.webhook?.address !== old)),
    said(token),
  );
  for (const { id } of list.get().tasks.filter(({ title }) => title.startsWith("Probe")))
    await list.remove(id);
  report(
    "deleted",
    await until(list, ({ tasks }) => tasks.every(({ title }) => !title.startsWith("Probe"))),
  );
  const gone = await list.change(made.id, { title: "Back again" });
  report("a deleted one stays deleted", !gone.ok, said(gone));
  list.close();
}

async function workflows(client: T3Client) {
  const environmentId = here(client);
  const settings = client.settings(environmentId);
  await until(settings, ({ loading }) => !loading);
  const list = client.workflows(environmentId);
  await until(list, ({ loading }) => !loading);
  await settings.set("workflowsEnabled", false);
  report(
    "off says so",
    await until(list, ({ unavailable }) => unavailable !== null),
    list.get().unavailable,
  );
  await settings.set("workflowsEnabled", true);
  report(
    "on",
    await until(list, ({ unavailable, loading }) => unavailable === null && !loading, 20_000),
    list.get(),
  );
  const cancelled = await list.cancel("nothing");
  report("an unknown run cannot be cancelled", !cancelled.ok, said(cancelled));
  const run = client.workflowRun(environmentId, "nothing");
  report("nor read", await until(run, ({ problem }) => problem !== null), run.get());
  run.close();
  list.close();
  settings.close();
}

async function access(client: T3Client) {
  const environmentId = here(client);
  const view = client.access(environmentId);
  report(
    "who may use the machine",
    (await until(view, ({ loading }) => !loading)) &&
      view.get().sessions.some(({ current }) => current),
    {
      ...view.get(),
      sessions: view.get().sessions.length,
      me: view.get().sessions.find(({ current }) => current),
    },
  );
  const made = await view.createLink({ label: "Probe link", access: "read" });
  report(
    "a link",
    made.ok &&
      made.link.addresses.length > 0 &&
      (await until(view, ({ links }) => links.some(({ label }) => label === "Probe link"))),
    made.ok
      ? {
          addresses: made.link.addresses.map(
            ({ name, url }) => `${name} ${url.replace(/token=.*/u, "token=…")}`,
          ),
          scopes: view.get().links[0]?.scopes,
        }
      : made,
  );
  if (made.ok) {
    const back = await view.revokeLink(made.link.id);
    report(
      "taken back",
      back.ok && (await until(view, ({ links }) => links.every(({ id }) => id !== made.link.id))),
      said(back),
    );
    const paired = await client.pair(made.link.addresses[0]!.url);
    report("and worth nothing", !paired.ok, said(paired));
  }
  const me = view.get().sessions.find(({ current }) => current);
  const own = me ? await view.revokeSession(me.id) : null;
  report("not this client itself", own?.ok === false, own && said(own));
  const host = () =>
    client.overview.get().hosts.find((one) => one.environmentId === environmentId)!;
  const before = host().label;
  const named = await client.renameMachine(environmentId, "Probe box");
  report(
    "another name",
    named.ok && (await until(client.overview, () => host().label === "Probe box")),
    said(named),
  );
  await client.renameMachine(environmentId, "");
  report(
    "and its own again",
    await until(client.overview, () => host().label === before),
    host().label,
  );
  view.close();

  const ports = client.forwards(environmentId);
  const none = await ports.start(3_000);
  report("no forward to this computer", !none.ok && ports.get().unavailable !== null, said(none));
  ports.close();
  const machines = client.machines();
  report(
    "an address for agents",
    await until(machines, ({ machines: [first] }) => first?.mcpUrl?.endsWith("/mcp") === true),
    machines.get().machines[0]?.mcpUrl,
  );
  machines.close();
}

export const later = { schedule, workflows, sharing: access };
