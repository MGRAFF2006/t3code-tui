import { OPEN_ALREADY } from "../open-already.ts";
import { mayNowhere, needing } from "../rights.ts";
import type { Action, App } from "../types.ts";
import { chooseThread, createDevicesPage, type DevicesPage, type OnMachine } from "./page.ts";
import { openControl, pictureOfDevice } from "./control.ts";
import { devicesOf } from "./known.ts";
import { openSources, turnDevices } from "./sources.ts";
import { withMachine } from "../projects/add.ts";

const pageOf = (app: App): DevicesPage | null => {
  const page = app.page();
  return page.places().includes("devices") ? (page as DevicesPage) : null;
};
const forDevice = (
  id: string,
  name: string,
  when: (about: OnMachine) => boolean,
  run: (app: App, about: OnMachine) => void,
  more: Partial<Action> = {},
): Action => ({
  id: `device.${id}`,
  name,
  on: "device",
  where: ["devices"],
  ...more,
  when: (app) => {
    const about = pageOf(app)?.device();
    return about ? when(about) : false;
  },
  run: (app) => {
    const about = pageOf(app)?.device();
    if (about) run(app, about);
  },
});

const OPERATE = "orchestration:operate";

export const deviceActions: ReadonlyArray<Action> = needing(
  {
    "device.give": OPERATE,
    "device.release": OPERATE,
    "device.off": OPERATE,
    "device.set": OPERATE,
  },
  [
    {
      id: "devices.open",
      name: "Devices",
      terms: ["simulator", "emulator", "phone", "tablet", "android", "ios"],
      when: (app) => pageOf(app) === null || OPEN_ALREADY,
      run: (app) => app.push(createDevicesPage(app)),
    },
    forDevice("give", "Give it to a thread", ({ device }) => device.openIn === null, chooseThread, {
      terms: ["start", "open", "boot"],
    }),
    forDevice(
      "release",
      "Take it from its thread",
      ({ device }) => device.openIn !== null,
      (app, { host, device }) => {
        const { openIn, id, hostId, name } = device;
        if (openIn === null) return;
        const devices = devicesOf(app, host.environmentId);
        void app.act(() => devices.release(openIn, id, hostId), {
          say: `${name} is free. ^Z undoes`,
          undo: () => devices.open(openIn, id, hostId),
        });
      },
    ),
    forDevice(
      "off",
      "Power off",
      ({ device }) => device.canPowerOff,
      (app, { host, device }) => {
        const { id, hostId, name, openIn } = device;
        const user = openIn ? app.rowOf(openIn)?.title : undefined;
        app.open({
          kind: "choose",
          title: `Power off ${name}?`,
          text: `${user === undefined ? "No thread has it open." : `“${user}” uses it and loses it.`} What is not saved on it is lost.`,
          answers: [
            {
              key: "y",
              label: "Power it off",
              run: () =>
                void app.act(() => devicesOf(app, host.environmentId).powerOff(id, hostId), {
                  say: `${name} is off.`,
                  busy: `Powering off ${name}`,
                }),
            },
            { key: "n", label: "Leave it on", run: () => {} },
          ],
        });
      },
      { keys: ["x"], hint: "power off", help: "power off the device", terms: ["shutdown", "stop"] },
    ),
    forDevice(
      "set",
      "Change what is set on it",
      ({ device }) => device.state === "on",
      (app, about) => void openControl(app, about),
      {
        keys: ["e"],
        hint: "set",
        help: "light or dark, size of text, place, apps",
        terms: [
          "dark mode",
          "location",
          "rotate",
          "network",
          "launch app",
          "open url",
          "accessibility",
        ],
      },
    ),
    forDevice(
      "picture",
      "Picture of its screen into the message",
      ({ device }) => device.state === "on" && device.openIn !== null,
      (app, about) => {
        const ref = about.device.openIn;
        if (ref) void pictureOfDevice(app, about, ref);
      },
      {
        keys: ["i"],
        hint: "picture",
        help: "a picture of its screen into the message",
        terms: ["screenshot", "capture", "image", "attach"],
      },
    ),
    {
      id: "devices.turn",
      name: (app) => {
        const [host, ...others] = pageOf(app)?.hosts() ?? [];
        const isOn =
          host && others.length === 0 && devicesOf(app, host.environmentId).get().setUp?.on;
        return others.length > 0 ? "Turn devices on or off" : `Turn devices ${isOn ? "off" : "on"}`;
      },
      terms: ["set up", "enable", "disable", "simulator"],
      on: "devices",
      where: ["devices"],
      when: (app) => pageOf(app) !== null && (mayNowhere(app, "settings:write") ?? true),
      run: (app) =>
        withMachine(app, "The devices of which machine?", (host) => turnDevices(app, host)),
    },
    {
      id: "devices.sources",
      name: "Where devices come from",
      terms: ["sources", "ssh", "host"],
      on: "devices",
      where: ["devices"],
      when: (app) => pageOf(app) !== null,
      run: (app) => openSources(app, pageOf(app)?.device()?.host ?? null),
    },
    {
      id: "devices.refresh",
      name: "Look for devices again",
      terms: ["refresh", "reload"],
      on: "devices",
      where: ["devices"],
      when: (app) => pageOf(app) !== null,
      run: (app) => {
        for (const { environmentId } of pageOf(app)?.hosts() ?? [])
          void app.act(() => devicesOf(app, environmentId).refresh(), { say: "Looked again." });
      },
    },
  ],
  (app) => pageOf(app)?.device()?.host.environmentId,
);
