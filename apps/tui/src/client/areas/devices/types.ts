/** Phones and tablets, simulated or real, that agents on a machine can use. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Result, Signal, ThreadRef } from "../../types.ts";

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

export interface DevicesState {
  readonly loading: boolean;
  /** Devices are switched off on the machine, or this client may not use them. */
  readonly unavailable: string | null;
  /** Those that run come first. */
  readonly devices: ReadonlyArray<Device>;
  /** Where devices come from: this machine, others over SSH, and services. */
  readonly sources: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    /** Why it shows none, or not all. */
    readonly problem: string | null;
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
  /** Stops watching. */
  readonly close: () => void;
}

export interface DeviceArea {
  readonly devices: (environmentId: EnvironmentId) => Devices;
}
