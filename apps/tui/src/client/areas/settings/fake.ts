import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import { CATALOGUE } from "./catalogue.ts";
import type { Setting, SettingsArea, SettingsState, SettingValue } from "./types.ts";

const words = ({ kind }: Pick<Setting, "kind">, value: SettingValue): string => {
  if (kind.type === "switch") return value === true ? "On" : "Off";
  if (kind.type === "choice")
    return kind.choices.find((choice) => choice.value === value)?.label ?? String(value);
  if (kind.type === "number")
    return value === null ? (kind.off ?? "") : `${String(value)} ${kind.unit}`;
  if (kind.type === "model")
    return value === null ? (kind.off ?? "") : (value as { model: string }).model;
  return String(value ?? "");
};
const PER_PROJECT = new Set([
  "defaultRuntimeMode",
  "defaultThreadEnvMode",
  "defaultModelSelection",
]);

/** Every setting of the catalogue at its default. Deleting tool calls is locked, to show how that looks. */
export function fakeSettings(simulation: Simulation): SettingsArea {
  const places = new Map<string, Source<SettingsState>>();
  const start = (): SettingsState => ({
    loading: false,
    problem: null,
    settings: CATALOGUE.map(({ key, field, label, group, kind, explanation }): Setting => {
      const whole = DEFAULT_SERVER_SETTINGS[key] as unknown;
      const value = ((field === undefined ? whole : (whole as Record<string, unknown>)[field]) ??
        (key === "idleCompaction" ? "onReturn" : null)) as SettingValue;
      return {
        id: field === undefined ? key : `${key}.${field}`,
        label,
        group,
        scope: PER_PROJECT.has(key) ? "project" : "machine",
        kind,
        value,
        shown: words({ kind }, value),
        default: value,
        from: "default",
        explanation: explanation ?? null,
        locked: key === "deleteOldToolCalls" ? "Managed by Example Corp." : null,
      };
    }),
  });
  return {
    settings: (environmentId, projectId) => {
      const key = `${environmentId}:${projectId ?? ""}`;
      const state = places.get(key) ?? createSignal(start());
      places.set(key, state);
      const change = (id: string, next: (setting: Setting) => Partial<Setting>) =>
        simulation.act("settings.set", environmentId, () => {
          const setting = state.get().settings.find((candidate) => candidate.id === id);
          if (!setting) return fail("This setting is not here.");
          if (setting.locked !== null) return fail(setting.locked);
          const patch = next(setting);
          const value = (patch.value === undefined ? setting.value : patch.value) as SettingValue;
          state.set({
            ...state.get(),
            settings: state
              .get()
              .settings.map((candidate) =>
                candidate === setting
                  ? { ...setting, ...patch, shown: words(setting, value) }
                  : candidate,
              ),
          });
          return { ok: true as const };
        });
      return {
        get: state.get,
        subscribe: state.subscribe,
        set: (id, value) => change(id, () => ({ value, from: projectId ? "project" : "machine" })),
        reset: (id) => change(id, (setting) => ({ value: setting.default, from: "default" })),
        close: () => {},
      };
    },
  };
}
