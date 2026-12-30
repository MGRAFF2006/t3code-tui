/** Repositories that are being cloned. T3 goes on by itself, so they only end here when they are done or stopped. */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Clone } from "../../client/areas/clone/types.ts";
import type { Action, App } from "../types.ts";
import { asAnswer } from "../../origin.ts";

interface Cloning {
  readonly environmentId: EnvironmentId;
  readonly name: string;
  readonly clone: Clone;
  /** Gets the project as soon as there is one, which is before its files are. */
  readonly made: (id: ProjectId) => void;
}
const running = new WeakMap<App["client"], Set<Cloning>>();
const cloningIn = (app: App) => {
  const known = running.get(app.client) ?? new Set<Cloning>();
  running.set(app.client, known);
  return known;
};

/** `owner/name`, an address, or `git@host:owner/name`. */
export const nameIn = (url: string): string =>
  url
    .replace(/\/+$/u, "")
    .replace(/\.git$/u, "")
    .split(/[/:]/u)
    .at(-1) ?? url;

const words = ({ name, clone }: Cloning): string => {
  const { step, percent } = clone.get();
  return `Cloning ${name}  ${step}${percent === null ? "" : ` ${percent}%`}`;
};

/** What a project that is not there yet is waiting for. */
export function cloningOf(app: App, environmentId: EnvironmentId, id: ProjectId): string | null {
  for (const each of cloningIn(app))
    if (each.environmentId === environmentId && each.clone.get().projectId === id)
      return words(each);
  return null;
}

function follow(app: App, one: Cloning): void {
  const { clone, name } = one;
  cloningIn(app).add(one);
  let stop = () => {};
  let isMade = false;
  const ended = new Promise<void>((resolve) => {
    const look = () => {
      app.redraw("data");
      const { state, projectId } = clone.get();
      if (projectId !== null && !isMade) {
        isMade = true;
        one.made(projectId);
      }
      if (state !== "running") resolve();
    };
    stop = clone.subscribe(asAnswer(look));
    look();
  });
  void app
    .busy(() => words(one), ended)
    .then(() => {
      stop();
      cloningIn(app).delete(one);
      const { state, problem } = clone.get();
      if (state === "done") app.say(`${name} is cloned.`);
      else if (state === "cancelled") app.say(`Stopped cloning ${name}.`);
      else {
        app.fail(`${name} was not cloned. ${problem ?? ""}`.trimEnd(), () => {
          void clone.retry().then((again) => {
            if (again.ok) follow(app, one);
            else app.fail(again.message);
          });
        });
        return;
      }
      clone.close();
    });
}

export function startClone(
  app: App,
  environmentId: EnvironmentId,
  url: string,
  made: (id: ProjectId) => void,
): void {
  const clone = app.client.clone(environmentId, { url });
  let told = false;
  follow(app, {
    environmentId,
    name: nameIn(url),
    clone,
    made: (id) => {
      if (!told) made(id);
      told = true;
    },
  });
}

export const cloneCommands = (app: App): ReadonlyArray<Action> =>
  [...cloningIn(app)].map((one) => ({
    id: `project.stopClone:${one.environmentId}:${one.name}`,
    name: `Stop cloning ${one.name}`,
    terms: ["cancel", "clone"],
    run: () => void app.act(() => one.clone.cancel()),
  }));
