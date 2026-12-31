/** What the list shows while nothing is open: a way to where the work is, or to a new thread. */
import type { KnownMachine } from "../../client/areas/known/types.ts";
import type { Item, Row } from "../../ui/blocks/list.ts";
import { quiet } from "../../ui/blocks/text.ts";
import { hasWorked, isLinked, knownBy } from "../connect/known.ts";
import { connectKnown } from "../connect/setup.ts";
import type { App } from "../types.ts";

const KNOWN = "first:machine:";
const COMING = "first:coming:";
const ANOTHER = "first:another";
const NEW = "first:new";
/** Of the hosts that only SSH knows. The sheet has all of them. */
const HOSTS = 3;
/** From here there is room for whole sentences. */
const WIDE = 70;

const here = (app: App) => app.overview().hosts.find(({ phase }) => phase === "connected");

/** Everything that is open is done, and that is certain. */
export function isEmpty(app: App): boolean {
  const { threads, freshness } = app.overview();
  const older = app.client.older.get().count;
  return (
    freshness === "live" &&
    here(app) !== undefined &&
    !threads.some(({ shelf }) => shelf === "active") &&
    threads.length + older > 0
  );
}

/** The rows ask for the machine with the work, and name those that are known. */
export const asksForWork = (app: App): boolean =>
  !hasWorked(app) && app.overview().hosts.filter(({ phase }) => phase === "connected").length < 2;

/** `machines`: known and not connected. */
export function firstItems(
  app: App,
  machines: ReadonlyArray<KnownMachine>,
  width: number,
  columns: number,
): ReadonlyArray<Item> {
  const host = here(app);
  const name = host?.label ?? "this machine";
  const all = app.overview().hosts.filter(({ phase }) => phase === "connected");
  /** One of these was just chosen. Its threads are on their way. */
  const coming = app.overview().hosts.filter(({ phase }) => phase === "connecting");
  const row = (key: string, title: string, about: string): Row => ({
    kind: "row",
    key,
    icon: null,
    title,
    tone: "normal",
    columns: Array.from({ length: columns }, (_, index) =>
      quiet(index === columns - 1 ? about : ""),
    ),
  });
  const begin = row(NEW, "New thread", `on ${name}`);
  if (!asksForWork(app)) {
    const names = all.map(({ label }) => label).toSorted((a, b) => a.localeCompare(b));
    const where = names.length > 2 ? `${names.length} machines` : names.join(" and ") || name;
    return [{ kind: "heading", text: `Nothing is open on ${where}.` }, begin];
  }
  const linked = machines.filter(isLinked);
  const hosts = machines.filter((machine) => !isLinked(machine)).slice(0, HOSTS);
  const computer = width < WIDE ? "your computer" : "the computer you are at";
  const which = host?.local === true ? ` This is ${name}, ${computer}.` : ` This is ${name}.`;
  return [
    { kind: "heading", text: `Nothing is open here.${which}` },
    { kind: "heading", text: "Is your work on another machine?" },
    ...coming.map(({ environmentId, label }) =>
      row(`${COMING}${environmentId}`, label, "connecting"),
    ),
    ...[...linked, ...hosts].map((machine) =>
      row(
        `${KNOWN}${machine.id}`,
        machine.before ? `${machine.name} needs new access` : machine.name,
        machine.before ? "" : knownBy(machine),
      ),
    ),
    row(ANOTHER, "Another machine", "over SSH or by a link"),
    begin,
  ];
}

/**
 * Enter alone leads to the work, if a machine is known where it can be. Hosts that only SSH knows count as long as nothing
 * was begun on this one that is still open or put off.
 */
export function firstMark(app: App, machines: ReadonlyArray<KnownMachine>): string {
  const { hosts, threads } = app.overview();
  if (hasWorked(app)) return NEW;
  const coming = hosts.find(({ phase }) => phase === "connecting");
  if (coming) return `${COMING}${coming.environmentId}`;
  const known =
    machines.find(isLinked) ??
    (threads.every(({ shelf }) => shelf === "settled") ? machines[0] : undefined);
  return known ? `${KNOWN}${known.id}` : NEW;
}

export const isFirstRow = (key: string | null): boolean => key?.startsWith("first:") === true;

export function enterFirst(app: App, machines: ReadonlyArray<KnownMachine>, key: string): void {
  if (key.startsWith(COMING)) app.say("It is being connected. Its threads come by themselves.");
  else if (key === NEW) app.table.run("app.new");
  else if (key === ANOTHER) app.table.run("connect.machine");
  else {
    const machine = machines.find(({ id }) => key === `${KNOWN}${id}`);
    if (machine) connectKnown(app, machine);
  }
}

export const aboutFirst = (key: string): { readonly foot: string; readonly enter: string } =>
  key === NEW
    ? { foot: "Enter begins one here.", enter: "begin" }
    : key === ANOTHER
      ? { foot: "Enter lists all that are known, and takes a link.", enter: "choose" }
      : { foot: "Enter connects it and shows what is open there.", enter: "connect" };
