import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Host, ThreadRef } from "../../types.ts";
import type { Device, DeviceAction, DeviceArea, DeviceSettings, DevicesState } from "./types.ts";

const ok = { ok: true } as const;

const PIXEL = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  ),
  (letter) => letter.charCodeAt(0),
);
const changed = (action: DeviceAction): Partial<DeviceSettings> => {
  switch (action.type) {
    case "setAppearance":
      return { appearance: action.value };
    case "setTextSize":
      return { textSize: action.value };
    case "setToggle":
      return { [action.setting]: action.value };
    case "setLocation":
      return { location: { latitude: action.latitude, longitude: action.longitude } };
    case "clearLocation":
      return { location: null };
    case "launchApp":
      return { app: { id: action.appId } };
    case "terminateApp":
      return { app: null };
    default:
      return {};
  }
};

/** Four devices from two sources on this computer. Another machine has them switched off. */
export function fakeDevices(
  simulation: Simulation,
  hosts: () => ReadonlyArray<Host>,
  someThread: (environmentId: EnvironmentId) => ThreadRef | null,
): DeviceArea {
  const machines = new Map<EnvironmentId, Source<DevicesState>>();
  const set = new Map<string, DeviceSettings>();
  const settingsOf = (key: string): DeviceSettings =>
    set.get(key) ?? {
      appearance: "light",
      textSize: "default",
      reduceMotion: false,
      networkEnabled: true,
      app: { id: "de.judo.board", name: "Judo Board" },
    };
  const start = (environmentId: EnvironmentId): DevicesState => {
    const host = hosts().find((one) => one.environmentId === environmentId);
    if (host?.local !== true)
      return {
        loading: false,
        unavailable: `Devices are off on ${host?.label ?? "this machine"}. m has “Turn devices on”.`,
        setUp: { on: false, agents: false },
        devices: [],
        sources: [],
      };
    const device = (
      id: string,
      hostId: string,
      name: string,
      rest: Partial<Device> = {},
    ): Device => ({
      id,
      hostId,
      name,
      platform: "android",
      system: "Android 16",
      physical: false,
      state: "off",
      openIn: null,
      canPowerOff: rest.state === "on" && rest.physical !== true,
      ...rest,
    });
    return {
      loading: false,
      unavailable: null,
      setUp: { on: true, agents: true },
      devices: [
        device("emulator-5554", "local", "Pixel 9", {
          state: "on",
          openIn: someThread(environmentId),
        }),
        device("R5CT", "local", "Galaxy Tab S9", { state: "on", physical: true }),
        device("Pixel_Fold", "local", "Pixel Fold"),
        device("A1B2", "mac-mini", "iPhone 17", { platform: "ios", system: "iOS 26.1" }),
      ],
      sources: [
        { id: "local", name: "This machine", problem: null, kind: "local", ssh: null },
        {
          id: "mac-mini",
          name: "Mac mini",
          problem: null,
          kind: "ssh",
          ssh: { name: "Mac mini", target: "mathis@mac-mini", port: null, identityFile: null },
        },
        {
          id: "expo",
          name: "Expo",
          problem: "Sign in to Expo on this machine first.",
          kind: "eas",
          ssh: null,
        },
      ],
    };
  };
  return {
    devices: (environmentId) => {
      const state = machines.get(environmentId) ?? createSignal(start(environmentId));
      machines.set(environmentId, state);
      const change = (
        action: string,
        id: string,
        hostId: string,
        next: (device: Device) => Partial<Device>,
      ) =>
        simulation.act(`devices.${action}`, environmentId, () => {
          const device = state
            .get()
            .devices.find((candidate) => candidate.id === id && candidate.hostId === hostId);
          if (device === undefined) return fail("This device is not here any more.");
          state.set({
            ...state.get(),
            devices: state
              .get()
              .devices.map((candidate) =>
                candidate === device ? { ...device, ...next(device) } : candidate,
              ),
          });
          return ok;
        });
      return {
        get: state.get,
        subscribe: state.subscribe,
        open: (ref, id, hostId) =>
          change("open", id, hostId, ({ physical }) => ({
            state: "on",
            openIn: ref,
            canPowerOff: !physical,
          })),
        release: (_ref, id, hostId) => change("release", id, hostId, () => ({ openIn: null })),
        powerOff: (id, hostId) =>
          change("powerOff", id, hostId, () => ({
            state: "off",
            openIn: null,
            canPowerOff: false,
          })),
        setUp: ({ on, agents }) =>
          simulation.act("devices.setUp", environmentId, () => {
            const now = state.get();
            const before = now.setUp ?? { on: false, agents: false };
            const next = { on: on ?? before.on, agents: agents ?? before.agents };
            state.set({
              ...now,
              setUp: next,
              unavailable: next.on ? null : "Devices are off here. m has “Turn devices on”.",
              ...(!next.on && { devices: [], sources: [] }),
            });
            return ok;
          }),
        settings: (id, hostId) =>
          simulation.act("devices.settings", environmentId, () => ({
            ok: true as const,
            settings: settingsOf(`${hostId}:${id}`),
          })),
        change: (id, hostId, action) =>
          simulation.act("devices.change", environmentId, () => {
            const key = `${hostId}:${id}`;
            set.set(key, { ...settingsOf(key), ...changed(action) });
            return { ok: true as const, settings: settingsOf(key) };
          }),
        picture: () =>
          simulation.act("devices.picture", environmentId, () => ({
            ok: true as const,
            bytes: PIXEL,
          })),
        testSource: ({ target }) =>
          simulation.act("devices.testSource", environmentId, () =>
            target.includes("nowhere")
              ? fail("Permission denied (publickey).")
              : { ok: true as const, answer: "It answers and has iOS simulators." },
          ),
        saveSource: (ssh, id) =>
          simulation.act("devices.saveSource", environmentId, () => {
            const now = state.get();
            const source = { name: ssh.name, problem: null, kind: "ssh" as const, ssh };
            state.set({
              ...now,
              sources: now.sources.some((each) => each.id === id)
                ? now.sources.map((each) => (each.id === id ? { ...source, id: each.id } : each))
                : [...now.sources, { ...source, id: ssh.target }],
            });
            return ok;
          }),
        removeSource: (id) =>
          simulation.act("devices.removeSource", environmentId, () => {
            const now = state.get();
            state.set({ ...now, sources: now.sources.filter((each) => each.id !== id) });
            return ok;
          }),
        refresh: () => simulation.act("devices.refresh", environmentId, () => ok),
        close: () => {},
      };
    },
  };
}
