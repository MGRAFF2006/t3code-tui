/** The settings of a machine and of its projects, by the catalogue. */
import { patchProjectOverrides } from "@t3tools/client-runtime/scoped-settings";
import { AuthSettingsWriteScope, sessionGrantsScope } from "@t3tools/contracts/auth";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import { isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ServerConfig } from "@t3tools/contracts/server";
import {
  DEFAULT_SERVER_SETTINGS,
  idleCompactionPatch,
  type IdleCompactionMode,
  type ProjectScopedServerSettingKey,
  PROJECT_SCOPED_SERVER_SETTING_KEYS,
  readsIdleCompactionModes,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts/settings";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Equal from "effect/Equal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, ask, type Asker } from "../../ask.ts";
import { failure, onlyRead } from "../../errors.ts";
import { modelLabel } from "../../models.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Result } from "../../types.ts";
import { notAnAddress } from "./address.ts";
import { backgroundPart, backgroundPatch, backgroundPreset } from "./background.ts";
import { CATALOGUE, type Definition } from "./catalogue.ts";
import { readSnoozeTimes, writeSnoozeTimes } from "./snooze-times.ts";
import type { Setting, Settings, SettingsArea, SettingsState, SettingValue } from "./types.ts";

const PER_PROJECT: ReadonlySet<string> = new Set(PROJECT_SCOPED_SERVER_SETTING_KEYS);
const idOf = ({ key, field }: Definition) => (field === undefined ? key : `${key}.${field}`);

function valueOf(settings: ServerSettings, { key, field }: Definition): SettingValue {
  if (key === "idleCompaction" && settings.idleCompaction === undefined)
    // An older server has the same choice under its first name.
    return readsIdleCompactionModes(settings)
      ? (settings.compactIdleThreads as string)
      : settings.compactIdleThreads
        ? "beforeCacheExpires"
        : "onReturn";
  if (key === "backgroundActivity" && field !== "profile") return backgroundPart(settings, field!);
  const value = settings[key] as unknown;
  if (key === "usageHistoryRetentionDays" && value === "unlimited") return null;
  if (key === "snoozePresets") return writeSnoozeTimes(settings.snoozePresets);
  return (
    field === undefined ? (value ?? null) : ((value as Record<string, unknown>)[field] ?? null)
  ) as SettingValue;
}

const standardOf = (settings: ServerSettings, definition: Definition): SettingValue =>
  definition.key === "backgroundActivity" && definition.field !== "profile"
    ? backgroundPreset(settings, definition.field!)
    : valueOf(DEFAULT_SERVER_SETTINGS, definition);

/** Older servers would drop these without a word. */
const isKept = ({ environment, observability }: ServerConfig, { key, needs }: Definition) =>
  (needs === undefined || environment.capabilities[needs] === true) &&
  (key !== "storageCleanup" || environment.capabilities.storageCleanup === true) &&
  (key !== "telemetryTier" || observability.telemetry !== undefined);

/** What T3 was started with goes before what is saved. */
const startedWith = ({ observability }: ServerConfig, { takes }: Definition): string | null => {
  if (takes === undefined) return null;
  const name = `otlp${takes[0]!.toUpperCase()}${takes.slice(1)}` as "otlpTraces";
  const source = observability[`${name}Source`];
  if (source !== "environment" && source !== "bootstrap") return null;
  const by = observability[`${name}Variable`] ?? "the way T3 Code was started there";
  return `Set to ${observability[`${name}Url`] ?? "off"} by ${by}.`;
};

const problemWith = (definition: Definition, value: SettingValue): string | null => {
  const { key, kind } = definition;
  const no = "This value does not fit here.";
  switch (kind.type) {
    case "switch":
      return typeof value === "boolean" ? null : no;
    case "choice":
      return kind.choices.some((choice) => choice.value === value) ? null : no;
    case "text": {
      if (typeof value !== "string") return no;
      const times = key === "snoozePresets" ? readSnoozeTimes(value) : null;
      return typeof times === "string" ? times : notAnAddress(idOf(definition), value);
    }
    case "number":
      if (value === null) return kind.off === null ? no : null;
      return Number.isInteger(value) &&
        (value as number) >= kind.least &&
        (value as number) <= kind.most
        ? null
        : `Enter a number from ${kind.least} to ${kind.most}.`;
    case "model":
      if (value === null) return kind.off === null ? "Choose a model." : null;
      return typeof value === "object" ? null : no;
  }
};

/** Whole objects are stored, so a part of one is filled up with the rest of what is used now. */
function patchOf(
  settings: ServerSettings,
  { key, field }: Definition,
  value: SettingValue,
): ServerSettingsPatch {
  if (key === "idleCompaction") return idleCompactionPatch(settings, value as IdleCompactionMode);
  if (key === "backgroundActivity" && field !== "profile")
    return backgroundPatch(settings, field!, value);
  // Choosing a profile drops the intervals someone set by hand before.
  if (key === "backgroundActivity")
    return { backgroundActivity: { schemaVersion: 1, profile: value, overrides: {} } } as never;
  if (key === "usageHistoryRetentionDays")
    return { usageHistoryRetentionDays: (value as number | null) ?? "unlimited" };
  if (key === "snoozePresets") {
    const times = readSnoozeTimes(String(value));
    return typeof times === "string" ? {} : { snoozePresets: times };
  }
  if (field === undefined) return { [key]: value };
  return { [key]: { ...(settings[key] as object), [field]: value } };
}

export function createSettings(services: Asker): SettingsArea {
  const { atoms, registry, hostLabel } = services;
  return {
    settings: (environmentId, projectId): Settings => {
      const configAtom = atoms.server.configValueAtom(environmentId);
      const projectAtom = projectId
        ? atoms.projects.projectAtom({ environmentId, projectId })
        : Atom.make(null);
      const sessionAtom = atoms.session.sessionStateAtom(environmentId);

      const row = (
        config: ServerConfig,
        mayWrite: boolean,
        definition: Definition,
        of: {
          readonly settings: ServerSettings;
          readonly sources: Readonly<Record<string, string>>;
        },
      ): Setting => {
        const { key, kind } = definition;
        const value = valueOf(of.settings, definition);
        const standard = standardOf(of.settings, definition);
        const source = projectId ? of.sources[key] : undefined;
        const { managedPolicy } = config;
        const lock = key === "telemetryTier" ? config.observability.telemetry : undefined;
        return {
          id: idOf(definition),
          label: definition.label,
          group: definition.group,
          scope: PER_PROJECT.has(key) ? "project" : "machine",
          kind,
          value,
          shown: words(config, definition, value),
          default: standard,
          from:
            source === "project" || source === "t3.json"
              ? source
              : Equal.equals(value, standard)
                ? "default"
                : "machine",
          explanation: definition.explanation ?? null,
          locked: !mayWrite
            ? onlyRead(hostLabel(environmentId))
            : managedPolicy && isManagedSettingPath(managedPolicy, key)
              ? `Managed by ${managedPolicy.organization}.`
              : key === "enablePreviewTunnel" && managedPolicy?.limits?.previewTunnel === false
                ? `Managed by ${managedPolicy.organization}.`
                : lock?.lockedBy
                  ? `Set to ${words(config, definition, lock.effectiveTier)} by ${lock.lockDetail ?? (lock.lockedBy === "environment" ? "the environment T3 was started in" : "a managed policy")}.`
                  : (startedWith(config, definition) ??
                    (projectId && !PER_PROJECT.has(key)
                      ? "This one is the same for every project of the machine."
                      : null)),
          testable:
            definition.takes !== undefined &&
            config.environment.capabilities.otlpEndpointCheck === true,
        };
      };
      const state = createSignal<SettingsState>({ loading: true, problem: null, settings: [] });
      const resolved = (settings: ServerSettings) =>
        projectId
          ? resolveProjectSettings(settings, projectId, registry.get(projectAtom), null)
          : { settings, sources: {} };
      const show = () => {
        const config = registry.get(configAtom);
        // What this client may do comes a moment later than the rest.
        if (config === null || AsyncResult.isInitial(registry.get(sessionAtom))) return;
        const session = AsyncResult.getOrElse(registry.get(sessionAtom), () => null);
        const mayWrite = session !== null && sessionGrantsScope(session, AuthSettingsWriteScope);
        const of = resolved(config.settings) as Parameters<typeof row>[3];
        const settings = CATALOGUE.filter((definition) => isKept(config, definition)).map(
          (definition) => row(config, mayWrite, definition, of),
        );
        const before = state.get();
        state.set(
          keep(before, {
            loading: false,
            problem: null,
            settings: keepRows(before.settings, settings, ({ id }) => id),
          }),
        );
      };
      const stop = registry.subscribe(
        Atom.make((get) => [get(configAtom), get(projectAtom), get(sessionAtom)] as const),
        () => queueMicrotask(show),
      );
      show();

      const write = async (
        id: string,
        patch: (settings: ServerSettings, definition: Definition) => ServerSettingsPatch | Result,
      ): Promise<Result> => {
        const config = registry.get(configAtom);
        const definition = CATALOGUE.find((candidate) => idOf(candidate) === id);
        const setting = state.get().settings.find((candidate) => candidate.id === id);
        if (!config || !definition || !setting) return failure("This setting is not here.");
        if (setting.locked !== null) return failure(setting.locked);
        const made = patch(config.settings, definition);
        if ("ok" in made) return made as Result;
        // T3 keeps it apart from the rest, because a lock can decide it and lowering it has to stop what still waits.
        if ("telemetryTier" in made && made.telemetryTier !== undefined)
          return act(
            services,
            atoms.server.setTelemetryTier,
            environmentId,
            { tier: made.telemetryTier, raise: true },
            "The setting could not be saved.",
          );
        return act(
          services,
          atoms.server.updateSettings,
          environmentId,
          { patch: made },
          "The setting could not be saved.",
        );
      };
      return {
        get: state.get,
        subscribe: state.subscribe,
        set: (id, value) =>
          write(id, (settings, definition) => {
            const problem = problemWith(definition, value);
            if (problem !== null) return failure(problem);
            const patch = patchOf(resolved(settings).settings as ServerSettings, definition, value);
            return projectId
              ? {
                  projectSettingsOverrides: {
                    [projectId]: patchProjectOverrides(settings, projectId, patch),
                  },
                }
              : patch;
          }),
        reset: (id) =>
          write(id, (settings, definition) =>
            projectId
              ? withoutOverride(
                  settings,
                  projectId,
                  definition.key as ProjectScopedServerSettingKey,
                )
              : patchOf(settings, definition, standardOf(settings, definition)),
          ),
        test: async (id) => {
          const config = registry.get(configAtom);
          const definition = CATALOGUE.find((candidate) => idOf(candidate) === id);
          const url = config && definition ? String(valueOf(config.settings, definition)) : "";
          if (definition?.takes === undefined || url === "")
            return failure("There is no address to try.");
          const answered = await ask(
            services,
            atoms.server.checkOtlpEndpoint,
            environmentId,
            { signal: definition.takes, url },
            "The address could not be tried.",
          );
          if (!answered.ok) return answered;
          const { value } = answered;
          if (value._tag === "Accepted")
            return { ok: true, answer: `It took them, in ${Math.round(value.latencyMs)} ms.` };
          return failure(
            value._tag === "Rejected"
              ? `It refused with HTTP ${value.status}.`
              : value.timedOut
                ? "It did not answer in time."
                : `${hostLabel(environmentId)} cannot reach it.`,
          );
        },
        close: stop,
      };
    },
  };
}

function withoutOverride(
  settings: ServerSettings,
  projectId: ProjectId,
  key: ProjectScopedServerSettingKey,
): ServerSettingsPatch {
  const { [key]: _gone, ...rest } = settings.projectSettingsOverrides[projectId] ?? {};
  return {
    projectSettingsOverrides: { [projectId]: Object.keys(rest).length === 0 ? null : rest },
  } as ServerSettingsPatch;
}

function words(config: ServerConfig, { kind, key }: Definition, value: SettingValue): string {
  switch (kind.type) {
    case "switch":
      return value === true ? "On" : "Off";
    case "choice":
      return (
        kind.choices.find((choice) => choice.value === value)?.label ??
        (key === "backgroundActivity" ? "Advanced" : String(value))
      );
    case "text":
      return typeof value === "string" && value !== "" ? value : "";
    case "number":
      if (value === null) return kind.off ?? "";
      return kind.unit === "seconds" && Number(value) >= 120 && Number(value) % 60 === 0
        ? `${Number(value) / 60} minutes`
        : `${String(value)} ${kind.unit}`;
    case "model":
      return value === null
        ? (kind.off ?? "")
        : modelLabel(config.providers, value as ModelSelection);
  }
}
