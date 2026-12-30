/** Reads and changes one agent of a machine with the rules of T3's own page for it. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/crypto-random-uuid -- the edge between atoms and the interface
import { newArgumentRow } from "@t3tools/client-runtime/argument-rows";
import {
  customModelDraft,
  readInstanceCustomModels,
  settleCustomModel,
  supportsCustomModels,
  withCustomModels,
} from "@t3tools/client-runtime/custom-model-editor";
import {
  defaultNewProviderName,
  NEW_PROVIDER_DEFINITIONS,
  newChatGptAccount,
  newChatGptAccountId,
  newProviderInstance,
  newProviderInstanceId,
  newProviderInstanceIdProblem,
  takenProviderInstanceIds,
} from "@t3tools/client-runtime/new-provider";
import {
  applyProviderDraft,
  EMPTY_PROVIDER_DRAFT,
  providerDraftProblems,
  withProviderDraftArguments,
  withProviderDraftText,
} from "@t3tools/client-runtime/provider-instance-draft";
import {
  buildProviderInstanceOverridePatch,
  canWriteProviderOverride,
  deriveProviderInstanceRows,
  describeProviderInstance,
  planProviderInstanceUpdate,
  type ProviderInstanceDescription,
  providerInstanceRemovalPrompt,
  removedInstanceManagedAgent,
  settleProviderInstanceSave,
  withProviderConfig,
} from "@t3tools/client-runtime/provider-instance-settings";
import {
  favoriteModelPatch,
  forgetModelPatch,
  hideModelsPatch,
  listProviderModels,
  moveProviderModel,
  orderModelsPatch,
  providerModelLists,
  providerModelLocks,
} from "@t3tools/client-runtime/provider-models";
import {
  providerSecretSettings,
  providerVariableForm,
  settleProviderSecret,
  settleProviderVariable,
  withoutProviderVariable,
} from "@t3tools/client-runtime/provider-secret-forms";
import { nextProviderConfigWithFieldValue } from "@t3tools/client-runtime/provider-settings-form";
import { configuredSecretSources } from "@t3tools/client-runtime/secret-request";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  sessionGrantsScope,
} from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  type ProviderInstanceConfig,
  ProviderInstanceId,
  type ProviderInstanceMutation,
} from "@t3tools/contracts/providerInstance";
import type { ServerConfig } from "@t3tools/contracts/server";
import type { ServerSettingsPatch } from "@t3tools/contracts/settings";
import * as Equal from "effect/Equal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { mSource } from "gt-i18n";
import { act, type Asker } from "../../ask.ts";
import { commandResult, done, failure, notConnected, onlyRead } from "../../errors.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { AgentKind, AgentSettings, AgentSettingsArea, AgentSettingsState } from "./types.ts";
import { argumentsOf, draftOf, fieldsOf, USAGE, variablesOf } from "./view.ts";

const GONE = "This agent is not on that machine any more.";
const NOT_SAVED = "The agent's settings could not be saved.";
const NO_FIELD = "This setting is not there any more.";
const CHATGPT = "chatgpt";
const CATCH_UP_MS = 3_000;
const QUIET = { reportFailure: false } as const;

export function createAgentSettings(services: Asker): AgentSettingsArea {
  const { atoms, registry, hostLabel } = services;
  const rights = (environmentId: EnvironmentId, get: <A>(atom: Atom.Atom<A>) => A) => {
    const answer = get(atoms.session.sessionStateAtom(environmentId));
    const session = AsyncResult.getOrElse(answer, () => null);
    const may = (scope: Parameters<typeof sessionGrantsScope>[1]) =>
      session !== null && sessionGrantsScope(session, scope);
    return {
      known: !AsyncResult.isInitial(answer),
      manages: may(AuthProvidersManageScope),
      writes: may(AuthSettingsWriteScope),
    };
  };
  const mutate = (
    environmentId: EnvironmentId,
    providerInstanceMutation: ProviderInstanceMutation,
    patch: ServerSettingsPatch = {},
  ) =>
    runAtomCommand(
      registry,
      atoms.server.updateSettings,
      { environmentId, input: { patch, providerInstanceMutation } },
      QUIET,
    );
  const isConnected = (environmentId: EnvironmentId) =>
    registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) === "connected";

  return {
    agentKinds: async (environmentId) => {
      const config = registry.get(atoms.server.configValueAtom(environmentId));
      if (config === null) return [];
      const taken = takenProviderInstanceIds(config.settings);
      return [
        {
          id: CHATGPT,
          name: "ChatGPT",
          note: "Codex with your ChatGPT subscription. T3 installs what it needs.",
          suggestedName: "Personal",
        },
        ...NEW_PROVIDER_DEFINITIONS.map((definition): AgentKind => ({
          id: definition.driverKind,
          name: definition.label,
          note: definition.badgeLabel ?? null,
          suggestedName: defaultNewProviderName(definition.driverKind, taken),
        })),
      ];
    },
    addAgent: async (environmentId, { kind, name }) => {
      const config = registry.get(atoms.server.configValueAtom(environmentId));
      if (config === null || !isConnected(environmentId))
        return failure(notConnected(hostLabel(environmentId)));
      if (name.trim() === "") return failure("Enter a name.");
      const definition = NEW_PROVIDER_DEFINITIONS.find(({ driverKind }) => driverKind === kind);
      let id: string;
      let instance: ProviderInstanceConfig;
      if (kind === CHATGPT) {
        id = newChatGptAccountId(crypto.randomUUID());
        instance = newChatGptAccount(name);
      } else {
        if (!definition) return failure("T3 on this computer does not know this kind of agent.");
        const draft = {
          driver: definition.driverKind,
          label: name,
          accentColor: "",
          instanceIdOverride: null,
          config: undefined,
        };
        const taken = takenProviderInstanceIds(config.settings);
        id = newProviderInstanceId(draft, taken);
        const problem = newProviderInstanceIdProblem(id, taken);
        if (problem !== null) return failure(problem);
        instance = newProviderInstance(draft);
      }
      const instanceId = ProviderInstanceId.make(id);
      const made = commandResult(
        await mutate(environmentId, { operation: "create", instanceId, instance }),
        hostLabel(environmentId),
        "The agent could not be added.",
      );
      return made.ok ? { ok: true, id: instanceId } : made;
    },
    agentSettings: (environmentId, instanceId): AgentSettings => {
      const configAtom = atoms.server.configValueAtom(environmentId);
      const describe = (config: ServerConfig): ProviderInstanceDescription | null => {
        const row = deriveProviderInstanceRows(config.settings, config.providers, instanceId).find(
          (candidate) => candidate.instanceId === instanceId,
        );
        return row
          ? describeProviderInstance({
              config,
              providers: config.providers,
              row,
              projectIds: null,
            })
          : null;
      };
      const modelsOf = (config: ServerConfig, description: ProviderInstanceDescription) =>
        providerModelLists({
          description,
          providers: config.providers,
          settings: config.settings,
          writes: [],
        });
      const nothing: AgentSettingsState = {
        loading: true,
        problem: null,
        name: "",
        program: "",
        fields: [],
        arguments: null,
        variables: [],
        models: [],
        canAddModels: false,
        removal: null,
        inProjects: [],
        locked: null,
      };
      const stateAtom = Atom.make((get): AgentSettingsState => {
        const config = get(configAtom);
        const { known, manages, writes } = rights(environmentId, get);
        if (config === null || !known) return nothing;
        const description = describe(config);
        if (description === null) return { ...nothing, loading: false, problem: GONE };
        const { row, name, definition } = description;
        const listing = listProviderModels(modelsOf(config, description), new Map(), "");
        return {
          loading: false,
          problem: null,
          name,
          program: definition?.label ?? row.driver,
          fields: fieldsOf(description),
          arguments: argumentsOf(description),
          variables: variablesOf(description),
          models: listing.rows.map(({ model, group, hidden }) => ({
            id: model.slug,
            name: model.name,
            favorite: group === "favorite",
            hidden,
            own: model.isCustom,
          })),
          canAddModels: supportsCustomModels(row.driver),
          removal:
            description.removalDenial === undefined && row.explicitInstance !== undefined
              ? { ...providerInstanceRemovalPrompt(row), onlyResets: row.isDefault }
              : null,
          inProjects: Object.entries(config.settings.projectSettingsOverrides).flatMap(
            ([projectId, own]) => {
              const on = own.providerInstances?.[instanceId]?.enabled;
              return on === undefined ? [] : [{ projectId: projectId as ProjectId, on }];
            },
          ),
          locked: manages && writes ? null : onlyRead(hostLabel(environmentId)),
        };
      });
      const state = createSignal(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) =>
        queueMicrotask(() => {
          const before = state.get();
          state.set(
            keep(before, {
              ...next,
              fields: keepRows(before.fields, next.fields, ({ id }) => id),
              models: keepRows(before.models, next.models, ({ id }) => id),
            }),
          );
        }),
      );

      /** The settings T3 sends to everybody come after its answer. */
      const until = (check: (config: ServerConfig) => boolean) =>
        new Promise<void>((resolve) => {
          const isThere = () => {
            const config = registry.get(configAtom);
            return config !== null && check(config);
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
      const caughtUp = (wanted: ProviderInstanceConfig | undefined) =>
        until(({ settings }) => Equal.equals(settings.providerInstances[instanceId], wanted));
      let last: Promise<unknown> = Promise.resolve();
      const inOrder = (
        work: (config: ServerConfig, is: ProviderInstanceDescription) => Promise<Result>,
      ) => {
        const next = last.then(async (): Promise<Result> => {
          const { locked, loading } = registry.get(stateAtom);
          const config = registry.get(configAtom);
          const description = config && describe(config);
          if (loading) return failure(`${hostLabel(environmentId)} is still loading.`);
          if (!config || !description) return failure(GONE);
          if (locked !== null) return failure(locked);
          if (!isConnected(environmentId)) return failure(notConnected(hostLabel(environmentId)));
          return work(config, description);
        });
        last = next.catch(() => {});
        return next;
      };
      /** A save replaces everything of the agent, so each begins with what the one before left. */
      const change = (
        make: (
          is: ProviderInstanceDescription,
          config: ServerConfig,
        ) => ProviderInstanceConfig | string,
      ) =>
        inOrder(async (config, is) => {
          const next = make(is, config);
          if (typeof next === "string") return failure(next);
          if (Equal.equals(next, is.instance)) return done;
          const { patch, providerInstanceMutation } = planProviderInstanceUpdate({
            settings: config.settings,
            providers: config.providers,
            instanceId,
            previous: is.instance,
            next,
            canWriteSettings: true,
          });
          const result = await mutate(environmentId, providerInstanceMutation, patch);
          if (result._tag === "Failure")
            return commandResult(result, hostLabel(environmentId), NOT_SAVED);
          const saved = settleProviderInstanceSave(result, providerInstanceMutation);
          if (!saved.saved) return failure(saved.error ?? NOT_SAVED);
          await caughtUp(saved.instance);
          return done;
        });
      const setting = (
        make: (
          config: ServerConfig,
          is: ProviderInstanceDescription,
        ) => ServerSettingsPatch | string | null,
      ) =>
        inOrder(async (config, is) => {
          const patch = make(config, is);
          if (typeof patch === "string") return failure(patch);
          return patch === null
            ? done
            : act(services, atoms.server.updateSettings, environmentId, { patch }, NOT_SAVED);
        });
      const sources = (config: ServerConfig) =>
        configuredSecretSources(config.settings.secretProviders);
      const locksOf = (config: ServerConfig, description: ProviderInstanceDescription) => {
        const locks = providerModelLocks({
          description,
          policy: config.managedPolicy,
          environment: hostLabel(environmentId),
          readOnly: false,
          canWriteSettings: true,
        });
        const said = (reason: Parameters<typeof mSource>[0] | null) =>
          reason === null ? null : (mSource(reason) ?? null);
        return {
          lists: said(locks.lists),
          favorites: said(locks.favorites),
          own: said(locks.customModels),
          raw: locks,
        };
      };

      return {
        get: state.get,
        subscribe: state.subscribe,
        set: (id, value) =>
          change((is) => {
            const field = fieldsOf(is).find((candidate) => candidate.id === id);
            if (!field) return NO_FIELD;
            if (field.locked !== null) return field.locked;
            if (field.kind.type === "secret") return "This is a secret. Enter it anew.";
            if (
              field.kind.type === "switch" ? typeof value !== "boolean" : typeof value !== "string"
            )
              return "This value does not fit here.";
            if (id === USAGE) return { ...is.instance, usageAccess: value ? "allowed" : "denied" };
            if (typeof value === "boolean") {
              const model = is.configFields.find(({ key }) => id === `config.${key}`);
              return model
                ? withProviderConfig(
                    is.instance,
                    nextProviderConfigWithFieldValue(is.instance.config, model, value),
                  )
                : NO_FIELD;
            }
            if (
              field.kind.type === "choice" &&
              !field.kind.choices.some((choice) => choice.value === value)
            )
              return "This value does not fit here.";
            const draft = withProviderDraftText(
              EMPTY_PROVIDER_DRAFT,
              is.instance,
              id as Parameters<typeof withProviderDraftText>[2],
              value,
            );
            return providerDraftProblems(draft, is).size > 0
              ? `“${field.label}” cannot be this.`
              : applyProviderDraft(draft, is);
          }),
        setSecret: (id, secret) =>
          change((is, config) => {
            const field = providerSecretSettings(is).find((candidate) => candidate.id === id);
            if (!field) return NO_FIELD;
            if (field.managedReason !== undefined) return field.managedReason;
            if (secret === null) return field.save("");
            if ("source" in secret && !field.acceptsReference)
              return "This one has to be entered. It cannot come from a source.";
            if ("value" in secret && secret.value.trim() === "") return "Enter the secret.";
            const settled = settleProviderSecret(field, draftOf(secret), sources(config));
            return "problem" in settled ? settled.problem : (settled.next ?? is.instance);
          }),
        setArguments: (values) =>
          change((is) =>
            is.hasCommandArguments
              ? applyProviderDraft(
                  withProviderDraftArguments(
                    EMPTY_PROVIDER_DRAFT,
                    is.instance,
                    values.map((value) => newArgumentRow(value)),
                  ),
                  is,
                )
              : "This agent takes no arguments.",
          ),
        setVariable: (before, { name, secret, to }) =>
          change((is, config) => {
            if (is.locks?.wholeEnvironment) return is.locks.reason;
            const original =
              before === null
                ? null
                : (is.environment.find((variable) => variable.name === before) ?? undefined);
            if (original === undefined) return "This variable is not there any more.";
            const form = providerVariableForm(original);
            // T3 would keep the old name without a word.
            if (
              to === undefined &&
              original?.valueRedacted === true &&
              (name.trim() !== original.name || !secret)
            )
              return "Enter the secret again to change its name or to show it.";
            const settled = settleProviderVariable(
              is,
              original,
              {
                name: name.trim(),
                sensitive: secret,
                value: to === undefined ? form.value : draftOf(to),
              },
              sources(config),
            );
            return "problem" in settled ? settled.problem : settled.next;
          }),
        removeVariable: (name) =>
          change((is) =>
            is.locks?.wholeEnvironment || is.locks?.environmentNames.has(name)
              ? is.locks.reason
              : is.environment.some((variable) => variable.name === name)
                ? withoutProviderVariable(is, name)
                : "This variable is not there any more.",
          ),
        setFavorite: (model, on) =>
          setting((config, is) => {
            const { favorites } = locksOf(config, is);
            return (
              favorites ??
              favoriteModelPatch(
                config.settings,
                config.providers,
                modelsOf(config, is).favorites,
                instanceId,
                model,
                on,
              )
            );
          }),
        setHidden: (models, hidden) =>
          setting((config, is) => {
            const { lists } = locksOf(config, is);
            if (lists !== null) return lists;
            const own = new Set(modelsOf(config, is).customModels.map(({ slug }) => slug));
            const wanted = models.filter((model) => !own.has(model));
            return wanted.length === 0
              ? "A model that was added by hand is always offered. Remove it instead."
              : hideModelsPatch(instanceId, wanted, hidden);
          }),
        moveModel: (model, to) =>
          setting((config, is) => {
            const { lists } = locksOf(config, is);
            if (lists !== null) return lists;
            const { rows } = listProviderModels(modelsOf(config, is), new Map(), "");
            const order = moveProviderModel(rows, model, to);
            return order === null ? "It cannot go further." : orderModelsPatch(instanceId, order);
          }),
        addModel: ({ id, name }) =>
          change((is, config) => {
            const { own } = locksOf(config, is);
            if (own !== null) return own;
            if (!supportsCustomModels(is.row.driver)) return "This agent takes no other models.";
            const { models, customModels } = modelsOf(config, is);
            const mode = { kind: "add" } as const;
            const settled = settleCustomModel(
              mode,
              { ...customModelDraft(mode), slug: id, name },
              models,
              customModels,
              null,
              mSource,
            );
            return settled.kind === "problem"
              ? settled.text
              : settled.kind === "saved"
                ? is.instance
                : withCustomModels(is.instance, settled.customModels);
          }),
        removeModel: async (model) => {
          let forget: ServerSettingsPatch | null = null;
          const removed = await change((is, config) => {
            const locks = locksOf(config, is);
            if (locks.own !== null) return locks.own;
            const mine = readInstanceCustomModels(is.instance);
            if (!mine.some(({ slug }) => slug === model))
              return "Only a model that was added by hand can be removed. Hide it instead.";
            forget = forgetModelPatch(
              config.settings,
              config.providers,
              instanceId,
              modelsOf(config, is),
              locks.raw,
              model,
            );
            return withCustomModels(
              is.instance,
              mine.filter(({ slug }) => slug !== model),
            );
          });
          // It is gone either way; a star or a place left behind only shows as an empty row.
          return removed.ok && forget !== null ? setting(() => forget) : removed;
        },
        setInProject: (projectId, on) =>
          inOrder(async ({ settings, environment }) => {
            if (environment.capabilities.projectProviderInstanceOverrides !== true)
              return failure("T3 on this machine is too old to differ for a project.");
            const session = AsyncResult.getOrElse(
              registry.get(atoms.session.sessionStateAtom(environmentId)),
              () => null,
            );
            if (!canWriteProviderOverride(session, settings, [projectId], instanceId))
              return failure(
                "This project has scripts or servers of its own, and this client may not write those. Pair it again with more access.",
              );
            const wanted = on ?? undefined;
            const saved = await act(
              services,
              atoms.server.updateSettings,
              environmentId,
              {
                patch: {
                  projectSettingsOverrides: buildProviderInstanceOverridePatch(
                    settings,
                    [projectId],
                    instanceId,
                    wanted,
                  ),
                },
              },
              NOT_SAVED,
            );
            // The entry of a project is stored whole, so the next change has to begin with this one.
            if (saved.ok)
              await until(
                (config) =>
                  config.settings.projectSettingsOverrides[projectId]?.providerInstances?.[
                    instanceId
                  ]?.enabled === wanted,
              );
            return saved;
          }),
        remove: () =>
          inOrder(async (_config, { removalDenial, row }) => {
            if (removalDenial !== undefined) return failure(removalDenial);
            if (row.explicitInstance === undefined)
              return failure("It has no settings of its own.");
            const removed = commandResult(
              await mutate(environmentId, { operation: "remove", instanceId }),
              hostLabel(environmentId),
              "The agent could not be removed.",
            );
            const agentId = removedInstanceManagedAgent(row.explicitInstance);
            if (!removed.ok || agentId === null) return removed;
            // T3 keeps the files while another one of its providers uses them.
            const cleaned = await act(
              services,
              atoms.server.uninstallAcpRegistryManagedBinary,
              environmentId,
              { agentId },
              "",
            );
            return cleaned.ok
              ? removed
              : failure(
                  `It is removed, but what was downloaded for it stays on ${hostLabel(environmentId)}.`,
                );
          }),
        close: stop,
      };
    },
  };
}
