/** The devices of a machine, as T3's device panel lists them. */
import { createDeviceEnvironmentAtoms, groupDevices } from "@t3tools/client-runtime/state/device";
import type { DeviceServiceState } from "@t3tools/contracts/device";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, type Asker } from "../../ask.ts";
import { errorSentence, failure } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import type { Device, DeviceArea, Devices, DevicesState } from "./types.ts";

const PLATFORMS = { ios: "iOS", android: "Android" } as const;

function devicesOf(
  service: DeviceServiceState,
  environmentId: EnvironmentId,
): ReadonlyArray<Device> {
  const booting = service.bootingDevices ?? [];
  const known = new Set(service.devices.map(({ hostId, id }) => `${hostId}:${id}`));
  // A pool names the device only once it runs, so what starts can be missing from the list.
  const all = [
    ...booting.filter(({ hostId, id }) => !known.has(`${hostId}:${id}`)),
    ...groupDevices(service.devices).flatMap(({ devices }) => devices),
  ];
  return all.map(({ hostId, id, name, platform, version, booted, physical }) => {
    const starts = booting.find((one) => one.hostId === hostId && one.id === id);
    const session = service.sessions.find((one) => one.hostId === hostId && one.deviceId === id);
    const threadId = session?.threadId ?? starts?.threadId;
    return {
      id,
      hostId,
      name,
      platform,
      system:
        version.trim() === ""
          ? null
          : /^\d/u.test(version)
            ? `${PLATFORMS[platform]} ${version}`
            : version,
      physical,
      state: booted ? "on" : starts ? "starting" : "off",
      openIn: threadId === undefined ? null : { environmentId, threadId },
      canPowerOff: booted && !physical,
    };
  });
}

function sourcesOf({
  hosts,
  hostStatus,
  hostStatusDetail,
  hostStatuses,
}: DeviceServiceState): DevicesState["sources"] {
  return hosts.map(({ id, label, kind, platforms }) => {
    const own = hostStatuses[id];
    const status = own?.status ?? (kind === "local" ? hostStatus : undefined);
    const detail = own?.detail ?? (kind === "local" ? hostStatusDetail : undefined);
    const missing = platforms.filter(({ available }) => !available);
    return {
      id,
      name: label,
      problem:
        detail ??
        (status === "failed"
          ? "It did not answer."
          : status === "installing"
            ? "Its tools are being installed."
            : platforms.length > 0 && missing.length === platforms.length
              ? (missing.find(({ reason }) => reason)?.reason ?? "It has no devices.")
              : null),
    };
  });
}

export function createDevices(services: Asker): DeviceArea {
  const { atoms, registry, hostLabel } = services;
  const device = createDeviceEnvironmentAtoms(atoms.runtime);
  return {
    devices: (environmentId): Devices => {
      const serviceAtom = device.state({ environmentId, input: {} });
      const stateAtom = Atom.make((get): DevicesState => {
        const none = { loading: false, devices: [], sources: [] };
        const host = hostLabel(environmentId);
        if (get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected")
          return { ...none, unavailable: `${host} is not connected.` };
        const result = get(serviceAtom);
        const service = AsyncResult.getOrElse(result, () => null);
        if (service === null)
          return AsyncResult.isFailure(result) && !result.waiting
            ? {
                ...none,
                unavailable: errorSentence(
                  Cause.squash(result.cause),
                  host,
                  "The devices could not be read.",
                ),
              }
            : { ...none, loading: true, unavailable: null };
        if (!service.onboardingCompleted || service.hostStatus === "disabled")
          return {
            ...none,
            unavailable: `Devices are not set up on ${host}. Set them up in T3 in the browser, under Settings.`,
          };
        return {
          loading: false,
          unavailable: null,
          devices: devicesOf(service, environmentId),
          sources: sourcesOf(service),
        };
      });
      const state = createSignal<DevicesState>(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) => state.set(keep(state.get(), next)), {
        immediate: true,
      });
      const platformOf = (id: string, hostId: string) =>
        state.get().devices.find((one) => one.id === id && one.hostId === hostId)?.platform;
      const gone = failure("This device is not here any more.");
      return {
        get: state.get,
        subscribe: state.subscribe,
        open: async ({ environmentId: threadHost, threadId }, deviceId, hostId) => {
          const platform = platformOf(deviceId, hostId);
          if (platform === undefined) return gone;
          if (threadHost !== environmentId)
            return failure("A thread can only use the devices of its own machine.");
          return act(
            services,
            device.open,
            environmentId,
            { threadId, hostId, deviceId, platform },
            "The device could not be opened.",
          );
        },
        release: ({ threadId }, deviceId, hostId) =>
          act(
            services,
            device.close,
            environmentId,
            { threadId, hostId, deviceId },
            "The device could not be taken from the thread.",
          ),
        powerOff: async (deviceId, hostId) => {
          const platform = platformOf(deviceId, hostId);
          return platform === undefined
            ? gone
            : act(
                services,
                device.shutdown,
                environmentId,
                { hostId, deviceId, platform },
                "The device could not be switched off.",
              );
        },
        refresh: () =>
          act(services, device.list, environmentId, {}, "The devices could not be looked for."),
        close: stop,
      };
    },
  };
}
