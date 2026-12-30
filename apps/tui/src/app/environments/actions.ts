import type { Machine } from "../../client/areas/machines/types.ts";
import { needing } from "../rights.ts";
import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App } from "../types.ts";
import { handOffActions } from "./hand-off.ts";
import { openAccess } from "./access.ts";
import { openLinks } from "./links.ts";
import { addRoute, forget, openDiagnosis, rename, turn } from "./machine.ts";
import { update } from "./update.ts";
import { openAnyPorts, openPorts } from "./ports.ts";
import { createEnvironments, type EnvironmentPage } from "./page.ts";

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

const connected = (app: App) => {
  const machine = machineOf(app);
  return machine !== null && (machine.phase === "connected" || "It is not connected.");
};

export const environmentActions: ReadonlyArray<Action> = needing(
  {
    "environment.update": "environment:maintain",
    "environment.access": "access:read",
    "environment.links": "access:read",
  },
  [
    {
      id: "page.environments",
      name: "Environments",
      terms: ["machines", "hosts", "servers", "connections", "remote"],
      when: (app) => pageOf(app) === null || OPEN_ALREADY,
      run: (app) => app.push(createEnvironments(app)),
    },
    {
      id: "environment.forwards",
      name: "Forwarded ports",
      terms: ["tunnel", "dev server", "localhost", "machine", "environment"],
      when: (app) => pageOf(app) === null,
      run: openAnyPorts,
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
        machineOf(app)?.phase === "connected" ||
        (machineOf(app) !== null && "It is not connected."),
      run: withMachine(update),
    },
    {
      id: "environment.rename",
      name: "Rename machine",
      terms: ["name", "label", "title", "environment"],
      on: "machine",
      when: connected,
      run: withMachine((app, _list, machine) => rename(app, machine)),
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
      id: "environment.access",
      name: "Who may use it",
      terms: ["pair", "clients", "sessions", "devices", "revoke"],
      on: "machine",
      when: connected,
      run: withMachine((app, _list, machine) => openAccess(app, machine)),
    },
    {
      id: "environment.ports",
      name: "Its ports on this computer",
      terms: ["forward", "dev server", "localhost"],
      on: "machine",
      when: connected,
      run: withMachine((app, _list, machine) => openPorts(app, machine)),
    },
    {
      id: "environment.diagnosis",
      name: "Why it does not answer",
      terms: ["problem", "report", "offline"],
      on: "machine",
      when: (app) => machineOf(app)?.diagnosis != null,
      run: withMachine((app, _list, machine) => openDiagnosis(app, machine)),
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
      danger: true,
      terms: ["forget", "delete"],
      keys: ["x"],
      where: ["environments"],
      on: "machine",
      hint: "remove",
      help: "remove the machine",
      when: (app) => machineOf(app) !== null,
      run: withMachine(forget),
    },
    ...handOffActions,
  ],
  (app) => machineOf(app)?.environmentId,
);
