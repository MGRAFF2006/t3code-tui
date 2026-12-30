/** Pairing by a link ends when the machine took it. That it is there, and what waits there, is known a moment later. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Result } from "../../client/types.ts";
import { waiting } from "../threads/state.ts";
import { isWorking } from "../threads/working.ts";
import type { App } from "../types.ts";

/** So long a machine that was just paired may take to connect, before that is said. */
const CONNECTS_MS = 5_000;

/** So long the threads of a machine that just connected are waited for, to say what is there. */
const THREADS_MS = 3_000;

/** Its threads come a moment after the machine itself. */
const arrived = (app: App, id: EnvironmentId | null) =>
  new Promise<void>((resolve) => {
    const isThere = () =>
      app.overview().threads.some(({ ref }) => ref.environmentId === id) || id === null;
    if (isThere()) {
      resolve();
      return;
    }
    const end = () => {
      stop();
      cancel();
      resolve();
    };
    const stop = app.client.overview.subscribe(() => isThere() && end());
    const cancel = app.clock.later(THREADS_MS, end);
  });

/** Says that it is there, and what works or waits on it. */
export async function welcome(app: App, name: string, id: EnvironmentId | null): Promise<void> {
  await arrived(app, id);
  const overview = app.overview();
  const isIts = ({ ref }: { readonly ref: { readonly environmentId: EnvironmentId } }) =>
    ref.environmentId === id;
  const works = overview.threads.filter((row) => isIts(row) && isWorking(row, overview)).length;
  const needs = waiting(overview).filter(isIts).length;
  const there = [
    ...(works > 0 ? [`${works} working`] : []),
    ...(needs > 0 ? [`${needs} ${needs === 1 ? "needs" : "need"} you`] : []),
  ];
  app.whenQuiet(`${name} is connected.${there.length > 0 ? ` ${there.join(", ")}.` : ""}`);
}

const there = (app: App) =>
  app
    .overview()
    .hosts.filter(({ phase }) => phase === "connected")
    .map(({ environmentId, label }) => ({ id: environmentId, label }));

/** Pairs, and says in the end which machine is connected now. */
export async function pair(app: App, link: string): Promise<Result> {
  const before = new Set(there(app).map(({ id }) => id));
  const come = () => there(app).find(({ id }) => !before.has(id));
  const result = await app.client.pair(link);
  if (!result.ok) return result;
  const arrives = new Promise<void>((resolve) => {
    const end = () => {
      stop();
      cancel();
      resolve();
    };
    const stop = app.client.overview.subscribe(() => come() && end());
    const cancel = app.clock.later(CONNECTS_MS, end);
    if (come()) end();
  });
  void arrives.then(() => {
    const host = come();
    if (host) return welcome(app, host.label, host.id);
    app.whenQuiet("Paired. This machine is remembered.");
  });
  return result;
}
