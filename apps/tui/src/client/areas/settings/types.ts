import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { Failure, Result, Signal } from "../../types.ts";

export type SettingValue = boolean | number | string | ModelSelection | null;

export type SettingKind =
  | { readonly type: "switch" }
  | {
      readonly type: "choice";
      readonly choices: ReadonlyArray<{ readonly value: string | null; readonly label: string }>;
    }
  /** `lines` is prose over several lines, `off` what an empty one means. */
  | {
      readonly type: "text";
      readonly lines: boolean;
      readonly placeholder: string;
      readonly off?: string;
    }
  /** `off` is what null means, such as "Never". Without it a number is needed. */
  | {
      readonly type: "number";
      readonly least: number;
      readonly most: number;
      readonly unit: string;
      readonly off: string | null;
    }
  /** One of `modelsFor`. */
  | { readonly type: "model"; readonly off: string | null };

/** One setting of a machine, described well enough to list it without knowing it. */
export interface Setting {
  readonly id: string;
  /** Its name in the desktop app. */
  readonly label: string;
  /** Where the desktop app has it. */
  readonly group: string;
  /** `project` ones can differ for a project. */
  readonly scope: "machine" | "project";
  readonly kind: SettingKind;
  readonly value: SettingValue;
  /** The value in words. */
  readonly shown: string;
  readonly default: SettingValue;
  readonly from: "default" | "machine" | "project" | "t3.json";
  readonly explanation: string | null;
  /** Why it cannot be changed here, if so. */
  readonly locked: string | null;
  /** An address of a receiver, for `test`. */
  readonly testable: boolean;
}

export interface SettingsState {
  readonly loading: boolean;
  readonly problem: string | null;
  /** In the order of the desktop app, groups together. */
  readonly settings: ReadonlyArray<Setting>;
}

export interface Settings extends Signal<SettingsState> {
  set(id: string, value: SettingValue): Promise<Result>;
  /** Back to the default, and for a project back to what the machine says. */
  reset(id: string): Promise<Result>;
  /** Lets the machine send something to the address of this setting, and says in words how it answered. */
  test(id: string): Promise<{ readonly ok: true; readonly answer: string } | Failure>;
  close(): void;
}

export interface SettingsArea {
  /** Of a machine, or what a project of it uses. T3's apps keep the rest, such as colours and keys, for themselves. */
  settings(environmentId: EnvironmentId, projectId?: ProjectId): Settings;
}
