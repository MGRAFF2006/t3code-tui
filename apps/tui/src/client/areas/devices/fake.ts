import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Host, ThreadRef } from "../../types.ts";
import type { Device, DeviceArea, DevicesState } from "./types.ts";

const ok = { ok: true } as const;

/** Four devices from two sources on this computer. Another machine has them switched off. */
export function fakeDevices(
  simulation: Simulation,
  hosts: () => ReadonlyArray<Host>,
  someThread: (environmentId: EnvironmentId) => ThreadRef | null,
): DeviceArea {
  const machines = new Map<EnvironmentId, Source<DevicesState>>();
  const start = (environmentId: EnvironmentId): DevicesState => {
    const host = hosts().find((one) => one.environmentId === environmentId);
    if (host?.local !== true)
      return {
        loading: false,
        unavailable: `Devices are not set up on ${host?.label ?? "this machine"}. Set them up in T3 in the browser, under Settings.`,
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
        { id: "local", name: "This machine", problem: null },
        { id: "mac-mini", name: "Mac mini", problem: null },
        { id: "expo", name: "Expo", problem: "Sign in to Expo on this machine first." },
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
        refresh: () => simulation.act("devices.refresh", environmentId, () => ok),
        close: () => {},
      };
    },
  };
}
