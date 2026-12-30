/** Machines: ways to reach one, T3 Code's version there, and one behind SSH. HOME needs a `box-plain` and a `box-locked` in its SSH configuration. */
import { report, until } from "./probe-tools.ts";
import type { T3Client } from "./types.ts";

const said = (value: object) => ("message" in value ? String(value.message) : "");

async function machines(client: T3Client) {
  const list = client.machines();
  report(
    "the saved machines",
    await until(
      list,
      ({ loading, machines: [first] }) =>
        !loading && first?.phase === "connected" && first.connect !== null,
    ),
    list.get(),
  );
  const first = () => list.get().machines[0]!;
  const id = first().environmentId;
  report(
    "one way is in use",
    await until(list, () => first().routes.some(({ active }) => active)),
    first().routes,
  );
  const only = await list.removeRoute(id, first().routes[0]!.id);
  report("the only way stays", !only.ok, said(only));
  const wrong = await list.addRoute(id, "http://127.0.0.1:9/pair#token=x");
  report("a link that leads nowhere", !wrong.ok, said(wrong));
  const off = await list.turn(id, false);
  report(
    "switched off",
    off.ok &&
      (await until(list, () => first().phase === "off")) &&
      client.overview.get().hosts.every((host) => host.environmentId !== id),
    said(off),
  );
  const on = await list.turn(id, true);
  report("and on", on.ok && (await until(list, () => first().phase === "connected")), said(on));
  const looked = await list.lookForUpdates();
  report("looks for a newer T3 Code", looked.ok, {
    said: said(looked),
    version: first().version,
    update: first().update,
  });
  const update = await list.update(id);
  report("a server from source is not updated from here", !update.ok, said(update));
  list.close();
}

async function ssh(client: T3Client) {
  const hosts = await client.sshHosts();
  report(
    "hosts of the SSH configuration",
    hosts.ok && hosts.hosts.some(({ name }) => name === "box-plain"),
    hosts,
  );
  const list = client.machines();
  await until(list, ({ loading }) => !loading);

  const bad = client.addSsh("nobody@127.0.0.1:1");
  report("nobody there", await until(bad, ({ state }) => state === "failed", 40_000), bad.get());

  const asked = client.addSsh("box-locked");
  report(
    "a passphrase is asked for",
    await until(client.sshQuestions, ({ questions }) => questions.length > 0, 40_000),
    client.sshQuestions.get(),
  );
  client.answerSsh(client.sshQuestions.get().questions[0]!.id, "wrong");
  report(
    "a wrong one again",
    await until(client.sshQuestions, ({ questions }) => (questions[0]?.attempt ?? 0) > 1, 40_000),
    client.sshQuestions.get(),
  );
  client.answerSsh(client.sshQuestions.get().questions[0]!.id, null);
  report(
    "no answer ends it",
    await until(asked, ({ state }) => state !== "running", 20_000),
    asked.get(),
  );
  report("and nothing is asked any more", client.sshQuestions.get().questions.length === 0);

  const right = client.addSsh("box-locked");
  await until(client.sshQuestions, ({ questions }) => questions.length > 0, 40_000);
  client.answerSsh(client.sshQuestions.get().questions[0]!.id, "open sesame");
  // An empty home: T3 Code is not there, and nothing happens without a yes.
  if (await until(right, ({ state }) => state === "asks", 60_000)) right.answer(true);
  report(
    "with the right one T3 Code starts there",
    await until(right, ({ state }) => state !== "running", 100_000),
    right.get(),
  );
  const id = right.get().environmentId;
  const found = () => list.get().machines.find(({ environmentId }) => environmentId === id);
  report(
    "and is connected",
    await until(list, () => found()?.phase === "connected", 30_000),
    found(),
  );
  if (id === null) return;

  await list.turn(id, false);
  await until(list, () => found()?.phase === "off");
  await list.turn(id, true);
  report(
    "comes back without a question",
    (await until(list, () => found()?.phase === "connected", 60_000)) &&
      client.sshQuestions.get().questions.length === 0,
    found()?.problem,
  );
  const gone = await client.forget(id);
  report("forgotten", gone.ok && (await until(list, () => found() === undefined)), gone);
  list.close();
}

export const reach = { machines, ssh };
