/** Diagnostics, storage, the browser of a thread, and devices. */
import { report, start, until } from "./probe-tools.ts";
import type { T3Client } from "./types.ts";

const said = (value: object) => ("message" in value ? String(value.message) : "");
const here = (client: T3Client) =>
  client.overview.get().hosts.find(({ local }) => local)!.environmentId;

async function diagnostics(client: T3Client) {
  const view = client.diagnostics(here(client));
  report("read", (await until(view, ({ readAt }) => readAt !== null)) && !view.get().loading, {
    ...view.get(),
    failures: view.get().failures.slice(0, 2),
    warnings: view.get().warnings.slice(0, 2),
    processes: view.get().processes.slice(0, 3),
    report: view.get().report.length,
  });
  report("the load", (view.get().load?.memoryUsed ?? 0) > 0 && (view.get().load?.cpus ?? 0) > 0);
  report(
    "a report without the home folder",
    view.get().report.includes("T3 Code ") && !view.get().report.includes("/home/"),
    view.get().report.slice(0, 600),
  );
  const wrong = await view.signal(1, 0, "interrupt");
  report("a program of somebody else stays", !wrong.ok, said(wrong));
  const again = await view.refresh();
  report("read again", again.ok, said(again));
  view.close();
}

async function storage(client: T3Client) {
  const environmentId = here(client);
  const view = client.storage(environmentId);
  report(
    "disks and database",
    (await until(view, ({ disks, database }) => disks.length > 0 && database !== null)) &&
      view.get().disks.some(({ holdsT3 }) => holdsT3),
    view.get(),
  );
  const settings = client.settings(environmentId);
  await until(settings, ({ loading }) => !loading);
  const none = await view.cleanUp();
  report("without a rule nothing is cleaned", !none.ok, said(none));
  await settings.set("storageCleanup.logsAfterDays", 3650);
  await until(view, ({ cannotCleanUp }) => cannotCleanUp === null);
  const before = view.get().lastCleanup?.at ?? 0;
  const cleaned = await view.cleanUp();
  report(
    "cleaned up",
    cleaned.ok && (await until(view, ({ lastCleanup }) => (lastCleanup?.at ?? 0) > before)),
    [said(cleaned), view.get().lastCleanup],
  );
  await settings.set("storageCleanup.logsAfterDays", null);
  const reclaimed = view.get().database?.canReclaim === false ? await view.reclaim() : null;
  report("reclaiming is refused where T3 cannot restart", reclaimed?.ok === false, [
    reclaimed && said(reclaimed),
    view.get().database?.why,
  ]);
  const tier = () => settings.get().settings.find(({ id }) => id === "telemetryTier");
  report("telemetry", tier() !== undefined, [tier()?.shown, tier()?.locked]);
  if (tier()?.locked === null) {
    const off = await settings.set("telemetryTier", "off");
    report("off", off.ok && (await until(settings, () => tier()?.value === "off")), said(off));
  }
  settings.close();
  view.close();
}

async function previews(client: T3Client) {
  const thread = await start(client, "multi-turn", "A page, please.");
  await until(thread, (value) => !value.loading && !value.running && value.entries.length > 1);
  const view = client.previews(thread.get().ref);
  report("no tabs", await until(view, ({ loading }) => !loading), view.get());
  const shell = client.terminal(thread.get().ref, null, { columns: 90, rows: 25 });
  await until(shell, ({ status }) => status === "running");
  shell.write(
    `node -e 'require("node:http").createServer((q, s) => { s.setHeader("content-type", "text/html"); s.end("<title>Probe page</title>hello"); }).listen(7656, "127.0.0.1")'\r`,
  );
  report(
    "a dev server is found",
    await until(view, ({ servers }) => servers.some(({ port }) => port === 7656), 30_000),
    view.get().servers,
  );
  const opened = await view.open("localhost:7656");
  const tab = () => view.get().tabs[0];
  report(
    "a tab",
    opened.ok &&
      (await until(view, () => tab() !== undefined && tab()?.state !== "loading", 30_000)),
    [said(opened), tab()],
  );
  if (tab()) {
    const closed = await view.closeTab(tab()!.id);
    report(
      "closed",
      closed.ok && (await until(view, ({ tabs }) => tabs.length === 0)),
      said(closed),
    );
  }
  const wrong = await view.open("not a page");
  report("no page without an address", !wrong.ok, said(wrong));
  const stopped = await view.stopServer(7656);
  report(
    "the server stops",
    stopped.ok &&
      (await until(view, ({ servers }) => servers.every(({ port }) => port !== 7656), 30_000)),
    said(stopped),
  );
  await shell.end();
  view.close();
  thread.close();
}

async function devices(client: T3Client) {
  const view = client.devices(here(client));
  report("devices or why not", await until(view, ({ loading }) => !loading), view.get());
  const refreshed = await view.refresh();
  report("looked again", typeof refreshed.ok === "boolean", said(refreshed));
  view.close();
  report(
    "a page of T3",
    client.webPage(here(client), "/settings/devices")?.endsWith("/settings/devices") === true,
    client.webPage(here(client), "/settings/devices"),
  );
}

export const care = { diagnostics, storage, previews, devices };
