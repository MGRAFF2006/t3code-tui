/** Text generators and sources of usage limits: two lists in a machine's settings with one key per address. */
// oxlint-disable effecttsgo/global-timers -- the edge between atoms and the interface
import type { ProvidersEnvironment } from "@t3tools/client-runtime/providers-matrix";
import {
  secretForUrl,
  type SecretForUrl,
  secretSettingDraftValue,
  settingSecretSources,
} from "@t3tools/client-runtime/secret-request";
import {
  nextTextGeneratorId,
  TEXT_GENERATOR_PRESETS,
  textGeneratorDisplayName,
  textGeneratorKeyNote,
  textGeneratorKeyProblem,
  textGeneratorLock,
} from "@t3tools/client-runtime/text-generators";
import {
  usageSourceId,
  usageSourceKeyProblem,
  usageSourceLock,
  usageSourceName,
  usageSourceUrlProblem,
  usageSourceUrlTaken,
  usageSourceWithUrl,
} from "@t3tools/client-runtime/usage-sources";
import {
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  sessionGrantsScope,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerConfig } from "@t3tools/contracts/server";
import {
  type ServerSettingsPatch,
  TextGeneratorConfig,
  type UsageLimitSourceConfig,
} from "@t3tools/contracts/settings";
import type { SettingsSecretValue } from "@t3tools/contracts/settingsSecretValue";
import { UsageLimitSourceId } from "@t3tools/contracts/usageLimitSourceId";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Equal from "effect/Equal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";
import { mSource } from "gt-i18n";
import { act, ask, type Asker } from "../../ask.ts";
import { failure, onlyRead } from "../../errors.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Failure, Result } from "../../types.ts";
import { draftOf, keptOf } from "../agent-settings/view.ts";
import type { NewSecret } from "../agent-settings/types.ts";
import type { NewService, Service, ServiceArea, ServicesState } from "./types.ts";

const CATCH_UP_MS = 3_000;
const NOT_SAVED = "This could not be saved.";
const isGenerator = Schema.is(TextGeneratorConfig);
const own = <A>(entries: Readonly<Record<string, A>>, id: string): A | undefined =>
  Object.hasOwn(entries, id) ? entries[id] : undefined;

/** The part of T3's settings page that decides what a policy forbids. */
const pageOf = (environmentId: EnvironmentId, config: ServerConfig): ProvidersEnvironment => ({
  environmentId,
  label: "",
  machine: "server",
  online: true,
  config,
  providers: config.providers,
  canManage: true,
  canWriteSettings: true,
});

interface List<Kind extends string, Config> {
  readonly gone: string;
  readonly read: (config: ServerConfig) => Readonly<Record<string, Config>>;
  readonly show: (config: ServerConfig, id: string, entry: Config) => Service<Kind>;
  readonly lock: (page: ProvidersEnvironment, id?: string) => string | null;
  /** The entry to store, or why not. */
  readonly make: (
    config: ServerConfig,
    id: string | null,
    before: Config | undefined,
    next: NewService<Kind>,
  ) => { readonly id: string; readonly entry: Config } | string;
  /** Asked before it is stored. */
  readonly check?: (id: string, entry: Config) => Promise<Result>;
  readonly turned: (entry: Config, on: boolean) => Config;
  readonly patch: (
    config: ServerConfig,
    id: string,
    entry: Config | null,
    isNew: boolean,
  ) => ServerSettingsPatch;
}

/** The key as it is sent, or why it cannot be. */
function keyFor(
  config: ServerConfig,
  saved: { readonly url: string; readonly secret: SettingsSecretValue } | null,
  url: string,
  key: NewSecret | undefined,
): SecretForUrl | string {
  const sources = settingSecretSources(config, saved?.secret);
  const draft = key && draftOf(key);
  const typed = draft === undefined ? "" : secretSettingDraftValue(draft, sources);
  if (typed === undefined)
    return (
      sources.find(({ id }) => id === draft?.sourceId)?.invalidReferenceMessage ??
      "This source of secrets is not there any more."
    );
  return secretForUrl(saved, url, typeof typed === "string" ? typed.trim() : typed);
}

function watchServices<Kind extends string, Config>(
  services: Asker,
  environmentId: EnvironmentId,
  list: List<Kind, Config>,
) {
  const { atoms, registry, hostLabel } = services;
  const configAtom = atoms.server.configValueAtom(environmentId);
  const sessionAtom = atoms.session.sessionStateAtom(environmentId);
  const stateAtom = Atom.make((get): ServicesState<Kind> => {
    const config = get(configAtom);
    const session = get(sessionAtom);
    if (config === null || AsyncResult.isInitial(session))
      return { loading: true, locked: null, items: [] };
    const known = AsyncResult.getOrElse(session, () => null);
    const may =
      known !== null &&
      sessionGrantsScope(known, AuthProvidersManageScope) &&
      sessionGrantsScope(known, AuthSettingsWriteScope);
    return {
      loading: false,
      locked: may ? list.lock(pageOf(environmentId, config)) : onlyRead(hostLabel(environmentId)),
      items: Object.entries(list.read(config)).map(([id, entry]) => list.show(config, id, entry)),
    };
  });
  const state = createSignal(registry.get(stateAtom));
  const stop = registry.subscribe(stateAtom, (next) =>
    queueMicrotask(() => {
      const before = state.get();
      state.set(keep(before, { ...next, items: keepRows(before.items, next.items, (i) => i.id) }));
    }),
  );
  /** The settings T3 sends to everybody come after its answer. A key is not in them, so only the rest is compared. */
  const caughtUp = (id: string, wanted: Config | null) =>
    new Promise<void>((resolve) => {
      const isThere = () => {
        const config = registry.get(configAtom);
        if (config === null) return false;
        const entry = own(list.read(config), id);
        if (entry === undefined || wanted === null) return entry === undefined && wanted === null;
        const shown = (one: Config) => ({ ...list.show(config, id, one), problem: null });
        return Equal.equals(shown(entry), shown(wanted));
      };
      const finish = () => {
        clearTimeout(limit);
        stopWaiting();
        resolve();
      };
      const limit = setTimeout(finish, CATCH_UP_MS);
      const stopWaiting = registry.subscribe(configAtom, () => {
        if (isThere()) queueMicrotask(finish);
      });
      if (isThere()) finish();
    });
  let last: Promise<unknown> = Promise.resolve();
  const inOrder = (id: string | null, work: (config: ServerConfig) => Promise<Result>) => {
    const next = last.then(async (): Promise<Result> => {
      const config = registry.get(configAtom);
      const { loading, locked } = registry.get(stateAtom);
      if (config === null || loading)
        return failure(`${hostLabel(environmentId)} is still loading.`);
      const lock = locked ?? list.lock(pageOf(environmentId, config), id ?? undefined);
      return lock === null ? work(config) : failure(lock);
    });
    last = next.catch(() => {});
    return next;
  };
  const write = async (
    config: ServerConfig,
    id: string,
    entry: Config | null,
    isNew = false,
  ): Promise<Result> => {
    const patch = list.patch(config, id, entry, isNew);
    const { updateSettings } = atoms.server;
    const result = await act(services, updateSettings, environmentId, { patch }, NOT_SAVED);
    if (result.ok) await caughtUp(id, entry);
    return result;
  };
  return {
    get: state.get,
    subscribe: state.subscribe,
    save: (id: string | null, next: NewService<Kind>) =>
      inOrder(id, async (config) => {
        const before = id === null ? undefined : own(list.read(config), id);
        if (id !== null && before === undefined) return failure(list.gone);
        const made = list.make(config, id, before, next);
        if (typeof made === "string") return failure(made);
        const checked = await list.check?.(made.id, made.entry);
        if (checked?.ok === false) return checked;
        // It can be removed during the check, and saving would add it back.
        const now = registry.get(configAtom) ?? config;
        if (id !== null && own(list.read(now), id) === undefined) return failure(list.gone);
        return write(now, made.id, made.entry, id === null);
      }),
    setOn: (id: string, on: boolean) =>
      inOrder(id, async (config) => {
        const entry = own(list.read(config), id);
        return entry === undefined ? failure(list.gone) : write(config, id, list.turned(entry, on));
      }),
    remove: (id: string) =>
      inOrder(id, async (config) =>
        own(list.read(config), id) === undefined ? failure(list.gone) : write(config, id, null),
      ),
    close: stop,
  };
}

const presets = TEXT_GENERATOR_PRESETS.map(({ id, label, kind, baseUrl }) => ({
  id,
  name: mSource(label),
  kind,
  address: baseUrl,
  needsKey: id !== "custom",
}));

/** T3 keeps no more than that it failed: nobody answered, or not in its format. */
const whyUnread = (error: string | null) =>
  error === "Could not read the HTTP quota source."
    ? "It did not answer, refused, or sent something else than T3 reads."
    : error;

export function createServices(services: Asker): ServiceArea {
  const { atoms, registry } = services;
  const askModels = (
    environmentId: EnvironmentId,
    input: { readonly id: ProviderInstanceId } & Record<string, unknown>,
  ) =>
    ask(
      services,
      atoms.server.listTextGeneratorModels,
      environmentId,
      input,
      "The service did not answer with its models.",
    );
  return {
    generatorPresets: async () => presets.map(({ id: _id, ...preset }) => preset),
    generators: (environmentId) => {
      const list: List<TextGeneratorConfig["kind"], TextGeneratorConfig> = {
        gone: "This text generator is not there any more.",
        read: ({ settings }) => settings.textGenerators,
        show: (_config, id, entry) => ({
          id,
          kind: entry.kind,
          name: textGeneratorDisplayName(entry),
          label: entry.label ?? "",
          address: entry.baseUrl,
          key: keptOf(entry.apiKey, entry.apiKey !== ""),
          on: entry.enabled,
          problem: null,
        }),
        lock: (page, id) => {
          const reason = textGeneratorLock(page, id);
          return reason === null ? null : (mSource(reason) ?? null);
        },
        make: (config, id, before, next) => {
          const baseUrl = next.address.trim();
          const label = next.label.trim();
          const preset = presets.find((one) => one.kind === next.kind && one.address === baseUrl);
          const key = keyFor(
            config,
            before ? { url: before.baseUrl, secret: before.apiKey } : null,
            baseUrl,
            next.key,
          );
          if (typeof key === "string") return key;
          if (before && key.leftBehind && key.value === "" && preset?.needsKey)
            return textGeneratorKeyNote();
          const problem = textGeneratorKeyProblem(key, !before && (preset?.needsKey ?? false));
          if (problem !== null) return problem;
          const entry = {
            kind: before?.kind ?? next.kind,
            ...(label === "" ? {} : { label }),
            baseUrl,
            apiKey: key.value,
            enabled: before?.enabled ?? true,
          };
          if (!isGenerator(entry)) return "Enter an http:// or https:// address.";
          return {
            id:
              id ?? nextTextGeneratorId(preset?.id ?? "custom", config.settings, config.providers),
            entry,
          };
        },
        check: async (id, config) => {
          const answer = await askModels(environmentId, {
            id: ProviderInstanceId.make(id),
            config,
          });
          return answer.ok ? { ok: true } : answer;
        },
        turned: (entry, enabled) => ({ ...entry, enabled }),
        patch: ({ environment }, id, entry, isNew) => ({
          textGenerators: {
            [ProviderInstanceId.make(id)]:
              entry !== null && !isNew && environment.capabilities.textGeneratorUpdates === true
                ? { update: entry }
                : entry,
          },
        }),
      };
      return {
        ...watchServices(services, environmentId, list),
        test: async (id) => {
          const answer = await askModels(environmentId, {
            id: ProviderInstanceId.make(id),
            test: true,
          });
          return answer.ok ? { ok: true, model: answer.value.testedModel ?? null } : answer;
        },
      };
    },
    generatorModels: async (environmentId) => {
      const config = registry.get(atoms.server.configValueAtom(environmentId));
      const answers = await Promise.all(
        Object.entries(config?.settings.textGenerators ?? {})
          .filter(([, { enabled }]) => enabled)
          .map(async ([key, entry]) => {
            const id = ProviderInstanceId.make(key);
            const service = textGeneratorDisplayName(entry);
            return { id, service, answer: await askModels(environmentId, { id }) };
          }),
      );
      return {
        models: answers.flatMap(({ id, service, answer }) =>
          answer.ok
            ? answer.value.models.map((model) => ({
                selection: { instanceId: id, model: model.id },
                label: model.name,
                service,
              }))
            : [],
        ),
        problems: answers.flatMap(({ service, answer }) =>
          answer.ok ? [] : [`${service}: ${(answer satisfies Failure).message}`],
        ),
      };
    },
    limitSources: (environmentId) =>
      watchServices<UsageLimitSourceConfig["kind"], UsageLimitSourceConfig>(
        services,
        environmentId,
        {
          gone: "This source of limits is not there any more.",
          read: ({ settings }) => settings.usageLimitSources,
          show: ({ usageLimitSources }, id, entry) => ({
            id,
            kind: entry.kind,
            name: usageSourceName(entry),
            label: entry.label ?? "",
            address: entry.url,
            key: keptOf(entry.managementKey, entry.managementKey !== ""),
            on: entry.enabled,
            problem: entry.enabled
              ? whyUnread(usageLimitSources?.find((reading) => reading.id === id)?.error ?? null)
              : null,
          }),
          lock: (page, id) => {
            const reason = usageSourceLock(page, id);
            return reason === null ? null : (mSource(reason) ?? null);
          },
          make: (config, id, before, next) => {
            const url = next.address.trim();
            const label = next.label.trim();
            const kind = before?.kind ?? next.kind;
            const { usageLimitSources } = config.settings;
            const wrong = usageSourceUrlProblem(url);
            if (wrong !== null) return wrong;
            const taken = usageSourceWithUrl(
              usageLimitSources,
              { kind, url },
              id === null ? undefined : UsageLimitSourceId.make(id),
            );
            if (taken) return usageSourceUrlTaken(taken);
            const key = keyFor(
              config,
              before ? { url: before.url, secret: before.managementKey } : null,
              url,
              next.key,
            );
            if (typeof key === "string") return key;
            const problem = usageSourceKeyProblem(kind, key);
            if (problem !== null) return problem;
            return {
              id: id ?? usageSourceId(url, usageLimitSources, kind),
              entry: {
                kind,
                ...(label === "" ? {} : { label }),
                url,
                managementKey: key.value,
                enabled: before?.enabled ?? true,
              },
            };
          },
          turned: (entry, enabled) => ({ ...entry, enabled }),
          patch: (_config, id, entry) => ({
            usageLimitSources: { [UsageLimitSourceId.make(id)]: entry },
          }),
        },
      ),
  };
}
