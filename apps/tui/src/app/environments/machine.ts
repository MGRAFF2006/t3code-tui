/** One machine as a form: the ways to it, T3 Code there, and whether this terminal uses it. */
import type { Machine, MachineList, MachineRoute } from "../../client/areas/machines/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { openLinks } from "./links.ts";
import type { App, PickRow } from "../types.ts";

export const PHASES: Readonly<Record<Machine["phase"], string>> = {
  connecting: "Connecting",
  connected: "Connected",
  reconnecting: "Reconnecting",
  offline: "Offline",
  blocked: "No access",
  off: "Not used",
};

const said = ({ active, refused, found }: MachineRoute) =>
  active
    ? "in use"
    : refused
      ? "did not let this terminal in"
      : found
        ? "found by itself"
        : undefined;

function openRoute(app: App, list: MachineList, machine: Machine, route: MachineRoute): void {
  const { environmentId, routes } = machine;
  const { address } = route;
  app.open({
    kind: "choose",
    title: `${route.name}, a way to ${machine.label}`,
    ...(address !== null && { text: address }),
    answers: [
      ...(routes[0] !== route
        ? [
            {
              key: "1",
              label: "Try it first",
              run: () =>
                void app.act(() => list.moveRoute(environmentId, route.id, 0), {
                  say: `${route.name} is tried first now.`,
                }),
            },
          ]
        : []),
      ...(route.editable
        ? [
            {
              key: "e",
              label: "Change the address",
              run: () =>
                app.open({
                  kind: "ask",
                  title: `Address of ${machine.label}`,
                  placeholder: "http://192.168.178.20:3773",
                  text: address ?? "",
                  enter: "change",
                  run: (text) => {
                    if (!URL.canParse(text.trim()))
                      return "This is not an address. It starts with http:// or https://";
                    void app.act(() => list.changeAddress(environmentId, text.trim()), {
                      busy: "Trying the new address",
                      say: "Changed.",
                    });
                    return null;
                  },
                }),
            },
          ]
        : []),
      ...(address === null
        ? []
        : [{ key: "c", label: "Copy the address", run: () => app.copy(address, "Address") }]),
      {
        key: "x",
        label: "Remove this way",
        ...(route.found && { note: "it comes back when it is found again" }),
        run: () =>
          void app.act(() => list.removeRoute(environmentId, route.id), {
            say: `${route.name} is removed.`,
          }),
      },
    ],
  });
}

export function addRoute(app: App, list: MachineList, { environmentId, label }: Machine): void {
  app.open({
    kind: "ask",
    title: `Another way to ${label}`,
    about: "Run `t3 pair` there and give it the address this way uses. The link works once.",
    placeholder: "The link from `t3 pair`",
    enter: "add",
    run: (text) => {
      const link = text.trim();
      if (!URL.canParse(link)) return "This is not a link. It starts with https:// or http://";
      void app.act(() => list.addRoute(environmentId, link), {
        busy: `Looking whether this is ${label}`,
        say: "Added.",
      });
      return null;
    },
  });
}

export function update(app: App, list: MachineList, machine: Machine): void {
  const { environmentId, label, version, update: now } = machine;
  if (now.running !== null) return;
  if (now.blocked !== null) {
    app.fail(now.blocked);
    return;
  }
  const { latest } = now;
  if (latest === null) {
    void app
      .act(() => list.lookForUpdates(), { busy: "Asking GitHub for the newest version" })
      .then((done) => {
        if (!done) return;
        const found = list.get().machines.find((each) => each.environmentId === environmentId);
        if (found?.update.latest) update(app, list, found);
        else app.say(`${label} has the newest version.`);
      });
    return;
  }
  const working = app
    .overview()
    .threads.filter((row) => row.ref.environmentId === environmentId && row.runningSince !== null);
  app.open({
    kind: "choose",
    title: `Update T3 Code on ${label}?`,
    text: `From ${version ?? "an unknown version"} to ${latest}. T3 Code restarts there${working.length > 0 ? `, and ${working.length} working ${working.length === 1 ? "thread" : "threads"} may be interrupted` : ""}.`,
    answers: [
      {
        key: "y",
        label: "Update it",
        run: () =>
          void app
            .busy(() => {
              const at = list.get().machines.find((each) => each.environmentId === environmentId);
              return `Updating ${label}  ${at?.update.running ?? ""}`.trimEnd();
            }, list.update(environmentId))
            .then((done) => {
              if (done.ok) app.say(`${label} has T3 Code ${latest} now.`);
              else app.fail(done.message);
            }),
      },
      { key: "n", label: "Not now", run: () => {} },
    ],
  });
}

export function turn(app: App, list: MachineList, { environmentId, on, label }: Machine): void {
  void app.act(() => list.turn(environmentId, !on), {
    busy: on ? `Leaving ${label}` : `Connecting to ${label}`,
    say: on ? `${label} is kept, but not used. ^Z undoes` : `${label} is used again. ^Z undoes`,
    undo: () => list.turn(environmentId, on),
  });
}

export function forget(app: App, { environmentId, label }: Machine): void {
  app.open({
    kind: "choose",
    title: `Remove ${label} from this terminal?`,
    text: "Its threads leave the list, and drafts for it are deleted here. Nothing changes on the machine except that this terminal loses its access.",
    answers: [
      {
        key: "y",
        label: "Remove it",
        run: () =>
          void app.busy(`Removing ${label}`, app.client.forget(environmentId)).then((done) => {
            if (done.ok) app.say(done.note ?? `${label} is removed.`);
            else app.fail(done.message);
          }),
      },
      { key: "n", label: "Keep it", run: () => {} },
    ],
  });
}

/** Asks for the machine again on each frame, because the form stays open while things change. */
export function openMachine(app: App, list: MachineList, id: Machine["environmentId"]): void {
  const find = () => list.get().machines.find(({ environmentId }) => environmentId === id) ?? null;
  const stop = list.subscribe(() => app.redraw("data"));
  const rows = (machine: Machine): ReadonlyArray<PickRow> => {
    const { routes, version, update: now, connect, on } = machine;
    return [
      ...routes.map((route, index) => ({
        ...formRow(
          `route:${route.id}`,
          index === 0 ? "Ways to it" : "",
          route.name,
          [route.address, said(route)].filter(Boolean).join("  "),
        ),
        run: () => openRoute(app, list, machine, route),
      })),
      {
        ...formRow("add", routes.length === 0 ? "Ways to it" : "", "add another"),
        run: () => addRoute(app, list, machine),
      },
      {
        ...formRow(
          "version",
          "T3 Code",
          version ?? "not known",
          now.running ??
            now.problem ??
            (now.latest === null ? undefined : `${now.latest} is there`),
        ),
        run: () => update(app, list, machine),
      },
      ...(connect
        ? [
            {
              ...formRow(
                "connect",
                "T3 Connect",
                connect.linked ? "linked" : "not linked",
                connect.problem ?? `Enter copies \`${connect.command}\``,
              ),
              run: () => app.copy(connect.command, "Command for that machine"),
            },
          ]
        : []),
      ...(machine.phase === "connected"
        ? [
            {
              ...formRow("links", "Its agents", "also work on other machines"),
              run: () => openLinks(app, machine),
            },
          ]
        : []),
      {
        ...formRow("use", "Used here", on ? "yes" : "no", on ? undefined : "it is only kept"),
        run: () => turn(app, list, machine),
      },
      { ...formAction("forget", "Remove it from this terminal"), run: () => forget(app, machine) },
    ];
  };
  app.open({
    kind: "form",
    title: find()?.label ?? "Machine",
    rows: () => {
      const machine = find();
      return machine ? rows(machine) : [];
    },
    closed: stop,
  });
}
