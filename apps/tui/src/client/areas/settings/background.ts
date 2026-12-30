/** The parts of how much T3 does in the background. Only what differs from the chosen profile is stored. */
import { backgroundActivityOverrideSettings } from "@t3tools/client-runtime/provider-advanced";
import {
  type BackgroundActivityOverrides,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts/settings";
import {
  getBackgroundActivityPresetSettings,
  normalizeBackgroundActivitySettings,
  resolveServerBackgroundActivitySettings,
} from "@t3tools/shared/backgroundActivitySettings";
import * as Duration from "effect/Duration";
import type { SettingValue } from "./types.ts";

type Part = keyof BackgroundActivityOverrides;
type Resolved = ReturnType<typeof resolveServerBackgroundActivitySettings>;

const read = (from: Resolved, part: string): SettingValue => {
  const value = from[part as Part];
  return typeof value === "boolean" ? value : Math.round(Duration.toMillis(value) / 1_000);
};

export const backgroundPart = (settings: ServerSettings, part: string): SettingValue =>
  read(resolveServerBackgroundActivitySettings(settings), part);

/** What the chosen profile says without changes. */
export const backgroundPreset = (settings: ServerSettings, part: string): SettingValue =>
  read(
    getBackgroundActivityPresetSettings(resolveServerBackgroundActivitySettings(settings).profile),
    part,
  );

export function backgroundPatch(
  settings: ServerSettings,
  part: string,
  value: SettingValue,
): ServerSettingsPatch {
  const { backgroundActivity } = backgroundActivityOverrideSettings(
    settings.backgroundActivity,
    resolveServerBackgroundActivitySettings(settings),
    { [part]: typeof value === "number" ? Duration.seconds(value) : value },
  );
  return { backgroundActivity: normalizeBackgroundActivitySettings(backgroundActivity) };
}
