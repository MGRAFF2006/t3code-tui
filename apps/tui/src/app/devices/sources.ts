/** Where devices come from: whether a machine offers any, and other computers it reaches over SSH. */
import type { Devices, DevicesState, SshSource } from "../../client/areas/devices/types.ts";
import type { Host } from "../../client/types.ts";
import { formAction, formRow } from "../../ui/blocks/sheet.ts";
import { withMachine } from "../projects/add.ts";
import { mayNot, refused } from "../rights.ts";
import { halfForm, startOver } from "../half-written.ts";
import type { App, PickRow } from "../types.ts";
import { devicesOf } from "./known.ts";

const RIGHT = "settings:write";
const TARGET = /^[^\s-]\S*$/u;

/** Turning them off lets go of every device that is open, so that needs a yes. */
export function turnDevices(app: App, host: Host): void {
  if (refused(app, host.environmentId, RIGHT)) return;
  const devices = devicesOf(app, host.environmentId);
  const isOn = devices.get().setUp?.on === true;
  const inUse = devices.get().devices.filter(({ openIn }) => openIn !== null).length;
  app.open({
    kind: "choose",
    title: `Turn devices ${isOn ? "off" : "on"} for ${host.label}?`,
    text: isOn
      ? `Agents and people cannot open simulators, emulators and phones there any more.${inUse > 0 ? " Those that are open now are let go." : ""}`
      : "T3 Code then downloads its tools for them with npm and starts them there. It uses the simulators, emulators and phones that machine already knows.",
    answers: [
      { key: "n", label: "Leave it", run: () => {} },
      {
        key: "y",
        label: isOn ? "Turn off" : "Turn on",
        run: () =>
          void app.act(() => devices.setUp({ on: !isOn }), {
            say: `Devices are ${isOn ? "off" : "on"} for ${host.label}.`,
            busy: isOn ? "Turning them off" : "Turning them on",
          }),
      },
    ],
  });
}

function form(
  app: App,
  host: Host,
  devices: Devices,
  source: { readonly id: string; readonly ssh: SshSource } | null,
): void {
  const half = halfForm<SshSource>(
    app,
    `devices:${host.environmentId}:${source?.id ?? ""}`,
    source?.ssh ?? { name: "", target: "", port: null, identityFile: null },
  );
  let tried: string | null = null;
  const put = (next: Partial<SshSource>) => {
    half.set(next);
    tried = null;
    app.redraw();
  };
  const ask = (
    key: string,
    name: string,
    value: string,
    about: string,
    placeholder: string,
    keep: (text: string) => string | null,
  ): PickRow => ({
    ...formRow(key, name, value),
    writes: true,
    run: () =>
      app.open({
        kind: "ask",
        title: name,
        about,
        placeholder,
        text:
          key === "port" ? String(half.get().port ?? "") : value.startsWith("not ") ? "" : value,
        enter: "keep",
        run: (text) => keep(text.trim()),
      }),
  });
  const missing = () =>
    half.get().target === ""
      ? "it has no address yet"
      : half.get().name === ""
        ? "it has no name yet"
        : null;
  const done = (say: string, run: () => ReturnType<Devices["removeSource"]>) => {
    app.closeSheets();
    void app.act(run, { say });
  };
  // Only one sheet stays below the questions of this one.
  app.closeSheets();
  app.open({
    kind: "form",
    title: source ? source.ssh.name : `Another computer for the devices of ${host.label}`,
    rows: () => [
      ask(
        "target",
        "Address",
        half.get().target || "not written yet",
        `As ssh on ${host.label} takes it. It signs in with a key of ${host.label}, never with a password.`,
        "me@mac-mini",
        (target) => {
          if (!TARGET.test(target)) return "Write a name or an address, such as me@mac-mini.";
          put({ target, ...(half.get().name === "" && { name: target.split("@").at(-1)! }) });
          return null;
        },
      ),
      ask(
        "name",
        "Name",
        half.get().name || "not written yet",
        "How the list calls it.",
        "Mac mini",
        (name) => {
          if (name === "") return "It needs a name.";
          put({ name });
          return null;
        },
      ),
      ask(
        "port",
        "Port",
        half.get().port === null ? "as ssh has it" : String(half.get().port),
        "Empty: as ssh has it.",
        "22",
        (text) => {
          const port = Number(text);
          if (text !== "" && !(Number.isInteger(port) && port > 0 && port < 65_536))
            return "A port is a number from 1 to 65535.";
          put({ port: text === "" ? null : port });
          return null;
        },
      ),
      {
        ...formRow("key", "Key", half.get().identityFile ?? "as ssh has it"),
        writes: true,
        run: () =>
          app.open({
            kind: "ask",
            title: "File of the key",
            about: `On ${host.label}. Empty: as ssh has it.`,
            placeholder: "~/.ssh/id_ed25519",
            text: half.get().identityFile ?? "",
            enter: "keep",
            run: (text) => {
              put({ identityFile: text.trim() || null });
              return null;
            },
          }),
      },
      ...startOver(app, half),
      {
        ...formAction("try", "Try it"),
        note: tried ?? "",
        disabled: half.get().target === "" ? "it has no address yet" : null,
        keep: true,
        run: () => {
          const wanted = { ...half.get(), name: half.get().name || half.get().target };
          void app
            .busy(`${host.label} tries ${half.get().target}`, devices.testSource(wanted))
            .then((found) => {
              tried = found.ok ? found.answer : found.message;
              app.redraw();
            });
        },
      },
      {
        ...formAction("save", source ? "Save" : "Add it"),
        disabled: missing(),
        run: () =>
          void app
            .act(() => devices.saveSource(half.get(), source?.id ?? null), {
              say: `${half.get().name} is ${source ? "saved" : "added"}.`,
              inForm: true,
            })
            .then((ok) => {
              if (!ok) return;
              half.clear();
              app.closeSheets();
            }),
      },
      ...(source
        ? [
            {
              ...formAction("remove", "Remove it"),
              danger: true,
              run: () =>
                app.open({
                  kind: "choose",
                  title: `Remove ${source.ssh.name}?`,
                  text: "Its devices leave the list. Nothing changes on that computer.",
                  answers: [
                    { key: "n", label: "Keep it", run: () => {} },
                    {
                      key: "y",
                      label: "Remove it",
                      run: () =>
                        done(`${source.ssh.name} is removed.`, () =>
                          devices.removeSource(source.id),
                        ),
                    },
                  ],
                }),
            },
          ]
        : []),
    ],
  });
}

const KINDS: Readonly<Record<DevicesState["sources"][number]["kind"], string>> = {
  local: "",
  ssh: "over SSH",
  eas: "Expo",
  simlock: "Simlock",
};

function open(app: App, host: Host): void {
  const devices = devicesOf(app, host.environmentId);
  const locked = mayNot(app, host.environmentId, RIGHT);
  app.open({
    kind: "form",
    title: `Where devices of ${host.label} come from`,
    rows: () => {
      const { setUp, sources, loading } = devices.get();
      const isOn = setUp?.on === true;
      return [
        {
          ...formRow("on", "Devices", loading ? "asking" : isOn ? "on" : "off"),
          disabled: locked,
          run: () => turnDevices(app, host),
        },
        ...(isOn
          ? [
              {
                ...formRow(
                  "agents",
                  "Agents",
                  setUp.agents ? "may take devices themselves" : "only use those they are given",
                ),
                disabled: locked,
                keep: true,
                run: () =>
                  void app.act(() => devices.setUp({ agents: !setUp.agents }), {
                    say: `Agents ${setUp.agents ? "only use devices they are given" : "may take devices themselves"}. ^Z undoes`,
                    undo: () => devices.setUp({ agents: setUp.agents }),
                  }),
              },
              ...sources.map(({ id, name, kind, problem, ssh }, index) => ({
                ...formRow(
                  `source:${id}`,
                  index === 0 ? "They come from" : "",
                  name,
                  problem ?? KINDS[kind],
                ),
                run: () => {
                  if (ssh) {
                    if (locked === null) form(app, host, devices, { id, ssh });
                    else app.fail(locked);
                  } else if (kind === "local")
                    app.say(problem ?? "The machine itself. It is always there.");
                  else
                    app.fail(
                      `${problem === null ? "" : `${problem} `}An account in the cloud is changed in T3 Code in the browser, under Settings, Devices.`,
                    );
                },
              })),
              {
                ...formRow(
                  "add",
                  sources.length === 0 ? "They come from" : "",
                  "add a computer over SSH",
                ),
                disabled: locked,
                run: () => form(app, host, devices, null),
              },
            ]
          : []),
      ];
    },
  });
}

export const openSources = (app: App, host: Host | null): void =>
  host
    ? open(app, host)
    : withMachine(app, "The devices of which machine?", (one) => open(app, one));
