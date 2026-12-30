import type { Machine } from "../../client/areas/machines/types.ts";
import type { Action, App } from "../types.ts";
import { handOffActions } from "./hand-off.ts";
import { openLinks } from "./links.ts";
import { addRoute, forget, turn, update } from "./machine.ts";
import { createEnvironments, type EnvironmentPage } from "./page.ts";
import { openSsh } from "./ssh.ts";

const pageOf = (app: App): EnvironmentPage | null => {
  const page = app.page();
  return page.places().includes("environments") ? (page as EnvironmentPage) : null;
};
const machineOf = (app: App) => pageOf(app)?.machine() ?? null;
const withMachine =
  (run: (app: App, list: EnvironmentPage["list"], machine: Machine) => void) => (app: App) => {
    const page = pageOf(app);
    const machine = page?.machine();
    if (page && machine) run(app, page.list, machine);
  };

export const environmentActions: ReadonlyArray<Action> = [
  {
    id: "page.environments",
    name: "Environments",
    terms: ["machines", "hosts", "servers", "connections", "remote"],
    when: (app) => pageOf(app) === null,
    run: (app) => app.push(createEnvironments(app)),
  },
  {
    id: "environment.ssh",
    name: "Connect over SSH",
    terms: ["machine", "environment", "remote", "server", "add"],
    run: openSsh,
  },
  {
    id: "environment.retry",
    name: "Connect now",
    terms: ["retry", "reconnect"],
    on: "machine",
    when: (app) => {
      const machine = machineOf(app);
      return machine !== null && machine.on && machine.phase !== "connected";
    },
    run: withMachine((app, _list, { environmentId, label }) => {
      app.client.retry(environmentId);
      app.say(`Trying ${label} again.`);
    }),
  },
  {
    id: "environment.update",
    name: "Update T3 Code there",
    terms: ["version", "upgrade"],
    on: "machine",
    when: (app) =>
      machineOf(app)?.phase === "connected" || (machineOf(app) !== null && "It is not connected."),
    run: withMachine(update),
  },
  {
    id: "environment.route",
    name: "Add another way to it",
    terms: ["address", "route", "tailscale"],
    on: "machine",
    when: (app) => machineOf(app) !== null,
    run: withMachine(addRoute),
  },
  {
    id: "environment.links",
    name: "Link it with other machines",
    terms: ["agents", "peer", "access"],
    on: "machine",
    when: (app) => {
      const machine = machineOf(app);
      return machine !== null && (machine.phase === "connected" || "It is not connected.");
    },
    run: withMachine((app, _list, machine) => openLinks(app, machine)),
  },
  {
    id: "environment.turn",
    name: (app) => (machineOf(app)?.on === false ? "Use it here again" : "Do not use it here"),
    terms: ["disable", "enable", "off", "on"],
    on: "machine",
    when: (app) => machineOf(app) !== null,
    run: withMachine(turn),
  },
  {
    id: "environment.forget",
    name: "Remove it from this terminal",
    terms: ["forget", "delete"],
    keys: ["x"],
    where: ["environments"],
    on: "machine",
    help: "remove the machine",
    when: (app) => machineOf(app) !== null,
    run: withMachine((app, _list, machine) => forget(app, machine)),
  },
  ...handOffActions,
];
