/** What happens at every start: connect to this machine, or say why not and what helps. */
import type { App } from "../types.ts";
import { lookFor, notFound } from "./looking.ts";
import { createConnectPage } from "./page.ts";

export async function connectAtStart(app: App, pairingLink: string | null): Promise<void> {
  if (pairingLink !== null) {
    const paired = await app.busy("Pairing", app.client.pair(pairingLink));
    if (paired.ok) app.say("Paired. This machine is remembered.");
    else app.push(createConnectPage(app, paired.message));
    return;
  }
  await lookFor(app, async () => {
    const connecting = app.client.connectLocal();
    const local = await (app.overview().hosts.length > 0
      ? connecting
      : app.busy("Looking for T3 Code on this machine", connecting));
    return local.ok ? null : local.message;
  });
  // With a machine that is only away there is something to read, and its state says so.
  if (app.overview().hosts.length > 0) return;
  // A new thread that somebody writes meanwhile says it itself: under their hands no other page may come.
  if (app.page().key === "threads") app.push(createConnectPage(app, notFound(app)));
}

/** The very first time there is nothing to look at, so the box for the first thread is open at once. */
export function firstThread(app: App): void {
  let stop = () => {};
  const look = () => {
    const { freshness, threads, hosts } = app.overview();
    if (hosts.length === 0 || freshness !== "live") return;
    stop();
    if (threads.length + app.client.older.get().count === 0 && app.page().key === "threads")
      app.anyway(() => app.table.run("app.new"));
  };
  stop = app.client.overview.subscribe(look);
  look();
}
