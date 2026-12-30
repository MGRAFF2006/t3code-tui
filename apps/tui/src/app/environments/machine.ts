/** One machine as a form: the ways to it, T3 Code there, and whether this terminal uses it. */
import type {
  Machine,
  MachineIcon,
  MachineList,
  MachineRoute,
  PullRequestSharing,
} from "../../client/areas/machines/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { paragraph } from "../../ui/blocks/text.ts";
import { SYMBOLS } from "../../ui/icons.ts";
import { shorten } from "../../ui/text/cells.ts";
import { count } from "../format.ts";
import { openAccess } from "./access.ts";
import { openLinks } from "./links.ts";
import { openPorts } from "./ports.ts";
import { refused } from "../rights.ts";
import { inClear, openInClear } from "../connect/in-clear.ts";
import type { App, PickRow } from "../types.ts";

/** A yes to another program is given on T3's page, which its own sign-in opens. Only that page knows what it asked for. */
const letAgentIn = (app: App, label: string, address: string, access: () => void) =>
  app.open({
    kind: "choose",
    title: `Other agents on ${label}`,
    text: `Give a program this address: ${address}\nIts sign-in opens a page of T3 in your browser. There you see what it asks for and say yes. After that it stands under “Who may use it”, where you can take it away.`,
    answers: [
      { key: "1", label: "Copy the address", run: () => app.copy(address, "MCP address") },
      { key: "2", label: "Who may use it", run: access },
    ],
  });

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
  let refused: string | null = null;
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
                    if (!/^https?:/iu.test(text.trim()) || !URL.canParse(text.trim()))
                      return "This is not an address. It starts with http:// or https://";
                    const next = text.trim();
                    // A machine can be off, so a second Enter takes what nobody answers at.
                    const anyway = refused === next;
                    refused = null;
                    return app
                      .enter(() => list.changeAddress(environmentId, next, anyway), {
                        busy: "Trying the new address",
                        say: "Changed.",
                      })
                      .then((why) => {
                        if (why?.startsWith("Nothing answers") !== true) return why;
                        refused = next;
                        return `${why} Enter again takes it anyway.`;
                      });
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
            say: `The way ${address ?? route.name} is removed.`,
          }),
      },
      { key: "n", label: "Leave it", run: () => {} },
    ],
  });
}

function rename(app: App, { environmentId, label }: Machine): void {
  app.open({
    kind: "ask",
    title: "Name of the machine",
    about: "Every app shows it. Empty gives the machine its own name back.",
    placeholder: "Its own name",
    text: label,
    enter: "rename",
    run: (text) => {
      const name = text.trim();
      if (name === label) return null;
      return app.enter(() => app.client.renameMachine(environmentId, name), {
        say: "Renamed. ^Z undoes",
        undo: () => app.client.renameMachine(environmentId, label),
      });
    },
  });
}

const ICONS: ReadonlyArray<readonly [MachineIcon, name: string]> = [
  ["server", "Server"],
  ["cloud", "Cloud VM"],
  ["linux", "Linux or WSL"],
  ["desktop", "Desktop"],
  ["laptop", "Laptop"],
  ["mac-mini", "Mini PC"],
  ["mac-studio", "Workstation"],
];
const iconName = (icon: MachineIcon) => ICONS.find(([each]) => each === icon)?.[1] ?? icon;
function openIcon(app: App, { environmentId, label, icon }: Machine): void {
  if (icon === null) return;
  const { chosen, own } = icon;
  const row = (key: string, title: string, to: MachineIcon | null): PickRow => ({
    key,
    title,
    ...(to === chosen && { right: "now" }),
    run: () =>
      void app.act(() => app.client.setMachineIcon(environmentId, to), {
        say: `The apps show ${label} as ${iconName(to ?? own)}. ^Z undoes`,
        undo: () => app.client.setMachineIcon(environmentId, chosen),
      }),
  });
  app.open({
    kind: "pick",
    title: `Picture of ${label} in the apps`,
    placeholder: "Type to filter",
    start: chosen ?? "own",
    rows: (query) =>
      [
        row("own", `What it takes itself for: ${iconName(own)}`, null),
        ...ICONS.map(([each, name]) => row(each, name, each)),
      ].filter(({ title }) => title.toLowerCase().includes(query.trim().toLowerCase())),
  });
}

/** What T3 found out about a connection that does not work, and what helps. */
export function openDiagnosis(app: App, { label, diagnosis }: Machine): void {
  if (!diagnosis) return;
  const { headline, steps, report } = diagnosis;
  app.open({
    kind: "text",
    title: `Why ${label} does not answer`,
    status: "The report has more than this page",
    foot: () => "c copies everything T3 found out, for a report.",
    keys: [{ key: "c", label: "copy the report", run: () => app.copy(report, "Report") }],
    lines: (width) => [
      ...paragraph(headline, width, { style: { bold: true } }),
      ...steps.flatMap((step) => paragraph(step, width, { symbol: { text: "-" } })),
    ],
  });
}

const SHARING: ReadonlyArray<readonly [PullRequestSharing, value: string, about: string]> = [
  ["off", "not shared", ""],
  ["read", "read", "what they show may be read through this one"],
  ["act", "read and act", "they may also comment and merge through its sign-in"],
];
const sharingWords = (allowed: PullRequestSharing) =>
  SHARING.find(([each]) => each === allowed)?.[1] ?? "";
function openSharing(app: App, { environmentId, label, pullRequests }: Machine): void {
  if (pullRequests === null) return;
  if (pullRequests.why !== null) {
    app.fail(pullRequests.why);
    return;
  }
  app.open({
    kind: "choose",
    title: `What may your other machines do with the pull requests of ${label}?`,
    text: "T3 then takes whichever machine is nearest to this client. It works between machines that both allow it and are signed in as the same account, and only from this client.",
    answers: SHARING.map(([allowed, words, note], index) => ({
      key: String(index + 1),
      label: `${words}${allowed === pullRequests.allowed ? `  ${SYMBOLS.done}` : ""}`,
      note,
      run: () =>
        void app.act(() => app.client.setPullRequestSharing(environmentId, allowed), {
          say: `Pull requests of ${label}: ${words}. ^Z undoes`,
          undo: () => app.client.setPullRequestSharing(environmentId, pullRequests.allowed),
        }),
    })),
  });
}

/** Whether others reach a machine is decided where T3 Code runs there, so all that helps here is what to type. */
const REACHES: ReadonlyArray<readonly [who: string, command: string]> = [
  ["From everywhere, over T3 Connect", "t3 connect link"],
  ["From devices in the same network", "t3 up --lan"],
  ["From your tailnet, over HTTPS", "t3 serve --tailscale-serve"],
  ["Shows how it is reached now", "t3 status"],
];
function openReach(app: App, { label }: Machine): void {
  app.open({
    kind: "pick",
    title: `How others reach ${label}`,
    placeholder: "Type to filter",
    enter: "copy the command",
    rows: (query) =>
      REACHES.filter(([who, command]) =>
        `${who} ${command}`.toLowerCase().includes(query.trim().toLowerCase()),
      ).map(([who, command]) => ({
        key: command,
        title: who,
        right: command,
        run: () => app.copy(command, `Command for ${label}`),
      })),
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
      return app.enter(() => list.addRoute(environmentId, link), {
        busy: `Looking whether this is ${label}`,
        say: "Added.",
      });
    },
  });
}

const interrupted = (app: App, id: Machine["environmentId"]) => {
  const working = app
    .overview()
    .threads.filter((row) => row.ref.environmentId === id && row.runningSince !== null).length;
  return working === 0 ? "" : `, and ${count(working, "working thread")} may be interrupted`;
};

export function update(app: App, list: MachineList, machine: Machine): void {
  const { environmentId, label, version, update: now } = machine;
  if (now.running !== null) return;
  if (now.blocked !== null) {
    app.fail(now.blocked);
    return;
  }
  const { latest } = now;
  if (latest === null) {
    const isHere = app.here();
    void app
      .act(() => list.lookForUpdates(), { busy: "Asking GitHub for the newest version" })
      .then((done) => {
        if (!done) return;
        const found = list.get().machines.find((each) => each.environmentId === environmentId);
        const next = found?.update.latest;
        // Its answer restarts T3 Code there, so it must not come in front of somebody who types elsewhere.
        if (found && next) {
          if (isHere(`T3 Code ${next} is there for ${label}.`)) update(app, list, found);
        } else app.say(`${label} has the newest version.`);
      });
    return;
  }
  app.open({
    kind: "choose",
    title: `Update T3 Code on ${label}?`,
    text: `From ${version ?? "an unknown version"} to ${latest}. T3 Code restarts there${interrupted(app, environmentId)}.`,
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

const TRACK = { stable: "stable", nightly: "nightly" } as const;

/** Which releases a machine gets. The other track is looked up first, because the machine's database can forbid it. */
async function moveTrack(app: App, list: MachineList, machine: Machine): Promise<void> {
  const { environmentId, label, version, track, update: now } = machine;
  if (track === null || now.running !== null) return;
  if (refused(app, environmentId, "environment:maintain")) return;
  const to = track === "stable" ? "nightly" : "stable";
  const found = await app.busy(
    `Asking for the newest ${TRACK[to]} release`,
    list.lookAtTrack(environmentId, to),
  );
  if (!found.ok) {
    app.fail(found.message);
    return;
  }
  const { move } = found;
  const { command, why } = move;
  if (why !== null) {
    app.open({
      kind: "choose",
      title: `${label} stays on ${TRACK[track]} releases`,
      text: why,
      answers: [
        { key: "n", label: "Leave it", run: () => {} },
        ...(command === null
          ? []
          : [{ key: "c", label: "Copy the command", run: () => app.copy(command, "Command") }]),
      ],
    });
    return;
  }
  app.open({
    kind: "choose",
    title: `Move ${label} to ${TRACK[to]} releases?`,
    text: [
      `From ${version ?? "an unknown version"} to ${move.version}. T3 Code restarts there${interrupted(app, environmentId)}.`,
      to === "nightly"
        ? "Nightly releases come every night and are tried by few. The way back is open only once a stable release knows the changes to the database."
        : "",
    ]
      .filter(Boolean)
      .join(" "),
    answers: [
      { key: "n", label: "Leave it", run: () => {} },
      {
        key: "y",
        label: "Move it",
        run: () =>
          void app
            .busy(
              () => {
                const at = list.get().machines.find((each) => each.environmentId === environmentId);
                return `Moving ${label}  ${at?.update.running ?? ""}`.trimEnd();
              },
              list.changeTrack(environmentId, to),
            )
            .then((done) => {
              if (done.ok) app.say(`${label} has T3 Code ${move.version} now.`);
              else app.fail(done.message);
            }),
      },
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

const NAMED = 3;
const listed = (names: ReadonlyArray<string>) =>
  [
    ...names.slice(0, NAMED).map((name) => `“${shorten(name, 40)}”`),
    ...(names.length > NAMED ? [`${names.length - NAMED} more`] : []),
  ].join(", ");

export function forget(app: App, list: MachineList, machine: Machine): void {
  const { environmentId, label, on } = machine;
  const { count: drafts, titles } = app.client.draftsOf(environmentId);
  app.open({
    kind: "choose",
    title: `Remove ${label} from this terminal?`,
    text: [
      "Its threads leave the list. Nothing changes on the machine except that this terminal loses its access.",
      drafts === 0
        ? ""
        : `${count(drafts, "draft")} you did not send ${drafts === 1 ? "is" : "are"} deleted, and ^Z does not bring that back: ${listed(titles)}.`,
    ]
      .filter(Boolean)
      .join(" "),
    answers: [
      ...(on
        ? [
            {
              key: "u",
              label: `Only stop using it${drafts === 0 ? "" : ", which keeps the drafts"}`,
              run: () => turn(app, list, machine),
            },
          ]
        : []),
      {
        key: "y",
        label: drafts === 0 ? "Remove it" : `Remove it and delete ${count(drafts, "draft")}`,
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
    const isConnected = machine.phase === "connected";
    const clear = inClear(app, id);
    return [
      ...(machine.diagnosis
        ? [
            {
              ...formRow("why", "Not reached", machine.diagnosis.headline),
              run: () => openDiagnosis(app, machine),
            },
          ]
        : []),
      ...routes.map((route, index) => ({
        ...formRow(
          `route:${route.id}`,
          index === 0 ? "Ways to it" : "",
          route.name,
          [route.address, said(route)].filter(Boolean).join("  "),
        ),
        run: () => openRoute(app, list, machine, route),
      })),
      ...(clear
        ? [
            {
              ...formRow("clear", "In plain text", "others in that network can read along"),
              run: () => openInClear(app, clear),
            },
          ]
        : []),
      {
        ...formRow("add", routes.length === 0 ? "Ways to it" : "", "add another"),
        run: () => addRoute(app, list, machine),
      },
      ...(isConnected
        ? [
            { ...formRow("name", "Name", machine.label), run: () => rename(app, machine) },
            ...(machine.icon === null
              ? []
              : [
                  {
                    ...formRow(
                      "icon",
                      "Picture",
                      iconName(machine.icon.chosen ?? machine.icon.own),
                      "in the apps that show one",
                    ),
                    run: () => openIcon(app, machine),
                  },
                ]),
          ]
        : []),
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
      ...(isConnected && machine.track !== null
        ? [
            {
              ...formRow(
                "track",
                "Releases",
                TRACK[machine.track],
                "Enter looks at the other ones",
              ),
              run: () => void moveTrack(app, list, machine),
            },
          ]
        : []),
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
            ...(connect.publishing
              ? [
                  {
                    ...formRow(
                      "publish",
                      "Tells phones",
                      connect.publishing.on ? "what agents do" : "nothing",
                      `Enter copies \`${connect.publishing.command}\``,
                    ),
                    run: () =>
                      app.copy(connect.publishing?.command ?? "", "Command for that machine"),
                  },
                ]
              : []),
          ]
        : []),
      ...(isConnected
        ? [
            {
              ...formRow("access", "Who may use it", "clients, links and requests"),
              run: () => openAccess(app, machine),
            },
            {
              ...formRow("reach", "Reachable", "by whom, and what changes it"),
              run: () => openReach(app, machine),
            },
            {
              ...formRow("ports", "Its ports", "open them on this computer"),
              run: () => openPorts(app, machine),
            },
            {
              ...formRow("links", "Its agents", "also work on other machines"),
              run: () => openLinks(app, machine),
            },
            ...(machine.pullRequests === null
              ? []
              : [
                  {
                    ...formRow(
                      "pulls",
                      "Pull requests",
                      sharingWords(machine.pullRequests.allowed),
                      machine.pullRequests.why ?? "for your other machines",
                    ),
                    run: () => openSharing(app, machine),
                  },
                ]),
            ...(machine.mcpUrl === null
              ? []
              : [
                  {
                    ...formRow("mcp", "Other agents", machine.mcpUrl, "how they get in"),
                    run: () =>
                      letAgentIn(app, machine.label, machine.mcpUrl!, () =>
                        openAccess(app, machine),
                      ),
                  },
                ]),
          ]
        : []),
      {
        ...formRow("use", "Used here", on ? "yes" : "no", on ? undefined : "it is only kept"),
        run: () => turn(app, list, machine),
      },
      {
        ...formAction("forget", "Remove it from this terminal"),
        danger: true,
        run: () => forget(app, list, machine),
      },
    ];
  };
  app.open({
    kind: "form",
    // It can get another name while this is open.
    get title() {
      return find()?.label ?? "Machine";
    },
    rows: () => {
      const machine = find();
      return machine ? rows(machine) : [];
    },
    closed: stop,
  });
}
