/** No machine is connected, and that is no short wait any more: what the pages say that would be empty without one. */
import type { MachineList } from "../../client/areas/machines/types.ts";
import type { Host } from "../../client/types.ts";
import { createEnvironments } from "../environments/page.ts";
import { openMachine } from "../environments/machine.ts";
import type { App } from "../types.ts";

/** Most machines are there long before this. The first try alone can take 15 seconds. */
const SHORT_MS = 10_000;

/** Since when each machine is not connected. One for the whole program, so that a page opened later does not begin to wait anew. */
const waits = new WeakMap<App["client"], ReadonlyMap<string, number>>();

export function watchSilence(app: App): void {
  if (waits.has(app.client)) return;
  const since = new Map<string, number>();
  const look = () => {
    for (const { environmentId, phase } of app.client.overview.get().hosts)
      if (phase === "connected") since.delete(environmentId);
      else if (!since.has(environmentId)) since.set(environmentId, app.clock.now());
  };
  waits.set(app.client, since);
  app.client.overview.subscribe(look);
  look();
}

/** A try has failed and it takes long, or the machine refuses. A new try changes nothing about that until it succeeds. */
function isSilent(app: App, { environmentId, phase }: Host): boolean {
  if (phase === "blocked") return true;
  if (phase === "connected" || phase === "connecting") return false;
  const since = waits.get(app.client)?.get(environmentId) ?? app.clock.now();
  return app.clock.now() - since >= SHORT_MS;
}

export interface Silence {
  readonly heading: string;
  readonly text: string;
  readonly enter: string;
  /** The same as a row of a page that has some. */
  readonly more: string;
  /** Leads to the page of the machine, or to all of them. */
  readonly look: () => void;
}

/** A form without rows closes by itself, so it waits for what it is about. */
const loaded = (list: MachineList) =>
  new Promise<void>((resolve) => {
    if (!list.get().loading) return resolve();
    const stop = list.subscribe(() => {
      if (list.get().loading) return;
      stop();
      resolve();
    });
  });

/** null while one is connected or can still come soon. */
export function silence(app: App): Silence | null {
  const { hosts } = app.overview();
  const [first, ...others] = hosts;
  if (first === undefined || !hosts.every((host) => isSilent(app, host))) return null;
  if (others.length > 0)
    return {
      heading: `None of your ${hosts.length} machines is connected.`,
      text: hosts.some(({ phase }) => phase !== "blocked")
        ? "They are tried again by themselves. Enter shows why, ^R tries them now."
        : "Enter shows why.",
      enter: "show them",
      more: "Show them",
      look: () => app.push(createEnvironments(app)),
    };
  const { label, phase, problem } = first;
  const why = first.silence ?? null;
  const again = phase !== "blocked";
  return {
    heading:
      why === null && problem !== null
        ? problem
        : `${label} ${first.answers ? "is not connected" : "does not answer"} yet.`,
    text: [
      why,
      again && why !== null ? "It is tried again by itself." : null,
      again ? "Enter shows more, ^R tries it now." : "Enter shows more.",
    ]
      .filter(Boolean)
      .join(" "),
    enter: "show more",
    more: "Show more",
    look: () => {
      const page = createEnvironments(app, first.environmentId);
      app.push(page);
      void loaded(page.list).then(() => openMachine(app, page.list, first.environmentId));
    },
  };
}

/** The machine an empty page waits for. */
export const awaited = (app: App): Host | undefined => {
  const { hosts } = app.overview();
  return hosts.find((host) => !isSilent(app, host)) ?? hosts[0];
};

/** While this is so the seconds count, because the words change after some of them. */
export const isWaiting = (app: App): boolean => {
  const { hosts } = app.overview();
  return hosts.length > 0 && hosts.every(({ phase }) => phase !== "connected") && !silence(app);
};
