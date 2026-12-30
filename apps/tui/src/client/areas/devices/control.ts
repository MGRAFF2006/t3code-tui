/** What is set on a running device, and what its screen shows. T3 does it with the tools of the machine that has the device. */
// oxlint-disable effecttsgo/global-fetch -- the address of a picture, outside of any Effect runtime
import type { createDeviceEnvironmentAtoms } from "@t3tools/client-runtime/state/device";
import { resolveDeviceHubAccess } from "@t3tools/client-runtime/state/deviceHubAccess";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DeviceDetail } from "@t3tools/contracts/device";
import * as Option from "effect/Option";
import { type Asker, ask } from "../../ask.ts";
import { failure, notConnected } from "../../errors.ts";
import type { Device, Devices, DeviceSettings, SshSource } from "./types.ts";

const PATIENCE_MS = 30_000;
const LARGEST = 20_000_000;
const HUB = "/api/device-hub";

const settingsOf = ({ settings, foregroundApp }: DeviceDetail): DeviceSettings => ({
  ...settings,
  app: foregroundApp,
});

export function createControl(
  services: Asker,
  device: ReturnType<typeof createDeviceEnvironmentAtoms>,
  environmentId: EnvironmentId,
  find: (id: string, hostId: string) => Device | undefined,
): Pick<Devices, "settings" | "change" | "picture" | "testSource"> {
  const { atoms, registry, hostLabel } = services;
  return {
    settings: async (deviceId, hostId) => {
      const read = await ask(
        services,
        device.detail,
        environmentId,
        { deviceId, hostId },
        "The device did not tell its settings.",
      );
      return read.ok ? { ok: true, settings: settingsOf(read.value) } : read;
    },
    change: async (deviceId, hostId, action) => {
      const changed = await ask(
        services,
        device.action,
        environmentId,
        { ...action, deviceId, hostId },
        "The device did not take it.",
      );
      return changed.ok ? { ok: true, settings: settingsOf(changed.value) } : changed;
    },
    picture: async (deviceId, hostId) => {
      const one = find(deviceId, hostId);
      const prepared = Option.getOrNull(
        registry.get(atoms.session.preparedConnectionValueAtom(environmentId)),
      );
      if (prepared === null) return failure(notConnected(hostLabel(environmentId)));
      if (one === undefined) return failure("This device is not here any more.");
      const no = failure("The device sent no picture.");
      try {
        const { httpBase, query } = await atoms.run(
          registry,
          resolveDeviceHubAccess({ prepared, hubBasePath: HUB }),
        );
        const vendor = one.platform === "ios" ? "serve-sim" : "serve-emu";
        const search = new URLSearchParams({ ...query, device: deviceId, hostId });
        const response = await fetch(`${httpBase}/vendor/${vendor}/api/screenshot?${search}`, {
          redirect: "error",
          signal: AbortSignal.timeout(PATIENCE_MS),
        });
        if (!response.ok) return no;
        const bytes = new Uint8Array(await response.arrayBuffer());
        return bytes.length === 0 || bytes.length > LARGEST ? no : { ok: true, bytes };
      } catch {
        return no;
      }
    },
    testSource: async (source) => {
      const answered = await ask(
        services,
        device.testHost,
        environmentId,
        configOf(source, "try"),
        "The computer could not be tried.",
      );
      if (!answered.ok) return answered;
      const { kind, platforms } = answered.value;
      const names = { ios: "iOS simulators", android: "Android devices" } as const;
      const there = platforms.filter(({ available }) => available);
      const missing = platforms.filter(({ available }) => !available);
      if (kind === "local")
        return failure("This is the machine itself, whose devices are here already.");
      if (there.length === 0)
        return failure(
          `It answers, but has no devices. ${missing.flatMap(({ reason }) => reason ?? []).join(" ")}`.trim(),
        );
      return {
        ok: true,
        answer: `It answers and has ${there.map(({ platform }) => names[platform]).join(" and ")}.`,
      };
    },
  };
}

export const configOf = ({ name, target, port, identityFile }: SshSource, id: string) => ({
  kind: "ssh" as const,
  id,
  label: name,
  target,
  ...(port !== null && { port }),
  ...(identityFile !== null && { identityFile }),
});
