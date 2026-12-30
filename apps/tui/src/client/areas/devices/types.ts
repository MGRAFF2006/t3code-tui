/** Phones and tablets, simulated or real, that agents on a machine can use. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DeviceActionInput, DeviceDetail } from "@t3tools/contracts/device";
import type { Failure, Result, Signal, ThreadRef } from "../../types.ts";

export interface Device {
  readonly id: string;
  /** Which of `sources` has it. Ids are unique only within one. */
  readonly hostId: string;
  readonly name: string;
  readonly platform: "ios" | "android";
  /** "iOS 19.2", as far as the machine knows. */
  readonly system: string | null;
  readonly physical: boolean;
  readonly state: "off" | "starting" | "on";
  /** The thread that has it open. */
  readonly openIn: ThreadRef | null;
  /** Never for a real one. */
  readonly canPowerOff: boolean;
}

/** Another computer whose devices can be used from here. The machine reaches it with its own SSH keys. */
export interface SshSource {
  readonly name: string;
  /** `mac-mini` or `me@192.168.178.20` */
  readonly target: string;
  readonly port: number | null;
  /** A key on the machine, not on this computer. */
  readonly identityFile: string | null;
}

/** What a running device says is set. What it does not say is left out. */
export type DeviceSettings = DeviceDetail["settings"] & {
  /** In front now. */
  readonly app: DeviceDetail["foregroundApp"];
};
type Without<Each> = Each extends unknown ? Omit<Each, "hostId" | "deviceId"> : never;
export type DeviceAction = Without<DeviceActionInput>;
type Answered = { readonly ok: true; readonly settings: DeviceSettings } | Failure;

export interface DevicesState {
  readonly loading: boolean;
  /** Devices are switched off on the machine, or this client may not use them. */
  readonly unavailable: string | null;
  /** null while the machine has not said. `agents`: they may take devices by themselves. */
  readonly setUp: { readonly on: boolean; readonly agents: boolean } | null;
  /** Those that run come first. */
  readonly devices: ReadonlyArray<Device>;
  /** Where devices come from: this machine, others over SSH, and services. */
  readonly sources: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    /** Why it shows none, or not all. */
    readonly problem: string | null;
    readonly kind: "local" | "ssh" | "eas" | "simlock";
    /** Of a computer over SSH, to change it. */
    readonly ssh: SshSource | null;
  }>;
}

export interface Devices extends Signal<DevicesState> {
  /** Starts it if it is off, which can take minutes, and gives it to the thread. */
  readonly open: (ref: ThreadRef, id: string, hostId: string) => Promise<Result>;
  /** Takes it from the thread. It goes on running. */
  readonly release: (ref: ThreadRef, id: string, hostId: string) => Promise<Result>;
  readonly powerOff: (id: string, hostId: string) => Promise<Result>;
  /** Looks for devices again. */
  readonly refresh: () => Promise<Result>;
  /** On: T3 installs its tools for devices on the machine. Off: every open one is let go. */
  readonly setUp: (next: { readonly on?: boolean; readonly agents?: boolean }) => Promise<Result>;
  readonly settings: (id: string, hostId: string) => Promise<Answered>;
  /** Comes back with all that is set then. */
  readonly change: (id: string, hostId: string, action: DeviceAction) => Promise<Answered>;
  /** What the screen shows, as a PNG. */
  readonly picture: (
    id: string,
    hostId: string,
  ) => Promise<{ readonly ok: true; readonly bytes: Uint8Array } | Failure>;
  /** Whether the machine gets into that computer, and what it finds there. Nothing is kept. */
  readonly testSource: (
    source: SshSource,
  ) => Promise<{ readonly ok: true; readonly answer: string } | Failure>;
  /** `id` null: a new one. */
  readonly saveSource: (source: SshSource, id: string | null) => Promise<Result>;
  readonly removeSource: (id: string) => Promise<Result>;
  /** Stops watching. */
  readonly close: () => void;
}

export interface DeviceArea {
  readonly devices: (environmentId: EnvironmentId) => Devices;
}
