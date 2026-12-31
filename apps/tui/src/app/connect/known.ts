/** Machines that are known here and not connected: which of them the list names, and which the person left out. */
import type { KnownMachine, KnownMachines } from "../../client/areas/known/types.ts";
import type { Host } from "../../client/types.ts";
import type { App } from "../types.ts";

const LEFT_OUT = "machines-left-out";
const WORKED = "worked-here";
const OPENED = "opened";

const lists = new WeakMap<App["client"], KnownMachines>();
/** One for the whole program. Nothing is contacted for it: a file of this computer, and what connected machines tell. */
export function knownIn(app: App): KnownMachines {
  const known = lists.get(app.client) ?? app.client.knownMachines();
  lists.set(app.client, known);
  return known;
}

export const isLinked = ({ ways, before }: KnownMachine): boolean =>
  before || ways.some(({ kind }) => kind === "link");

/** `laptop knows it`: how this program knows of it. */
export function knownBy({ ways, before }: KnownMachine): string {
  if (before) return "needs new access";
  const [way] = ways;
  if (way?.kind === "link") return `${way.throughLabel} knows it`;
  return way?.from === "config" ? "in your SSH settings" : "connected before";
}

const LOOK_AGAIN_MS = 10_000;
const read = new WeakMap<
  App["client"],
  { readonly at: number; readonly names: ReadonlyArray<string> }
>();
/** Every frame of the list asks. The file is read again now and then, because another window can have changed it. */
export function leftOut(app: App): ReadonlyArray<string> {
  const known = read.get(app.client);
  const at = app.clock.now();
  if (known && at - known.at < LOOK_AGAIN_MS) return known.names;
  const names = readLeftOut(app);
  read.set(app.client, { at, names });
  return names;
}
function readLeftOut(app: App): ReadonlyArray<string> {
  try {
    const names: unknown = JSON.parse(app.kept.read(LEFT_OUT) ?? "[]");
    return Array.isArray(names) ? names.filter((name) => typeof name === "string") : [];
  } catch {
    return [];
  }
}
export function leaveOut(app: App, name: string, out: boolean): void {
  const others = readLeftOut(app).filter((each) => each !== name);
  app.kept.write(LEFT_OUT, JSON.stringify(out ? [...others, name] : others));
  read.delete(app.client);
  app.redraw();
}

/** Waiting brings nothing: only the person can give this client access there. */
export const needsAccess = ({ signIn, replaced }: Host): boolean => signIn || replaced === true;

/** Those the list has a line for. Hosts of the SSH settings may be anything, and one whose threads are there is only away. */
export function missing(
  app: App,
  machines: ReadonlyArray<KnownMachine>,
): ReadonlyArray<KnownMachine> {
  const { hosts, threads } = app.overview();
  const out = new Set(leftOut(app));
  const shown = new Set(
    hosts
      .filter(
        (host) =>
          !needsAccess(host) && threads.some(({ ref }) => ref.environmentId === host.environmentId),
      )
      .map(({ label }) => label),
  );
  return machines.filter(
    (machine) => isLinked(machine) && !out.has(machine.name) && !shown.has(machine.name),
  );
}

/** Whoever opened a thread here or used a second machine has found their work, and is not asked for it again. */
export const hasWorked = (app: App): boolean => app.kept.read(WORKED) !== null;
export const hasOpened = (app: App): boolean => app.kept.read(WORKED) === OPENED;
/** `opened`: a thread was opened, not only a second machine connected. */
export const noteWork = (app: App, opened = false): void => {
  if (opened ? !hasOpened(app) : !hasWorked(app))
    app.kept.write(WORKED, opened ? OPENED : "connected");
};
