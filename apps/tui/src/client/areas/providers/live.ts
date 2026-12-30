/** The agents of a machine, as its server reports them. */
import { deriveProviderInstanceRows } from "@t3tools/client-runtime/provider-instance-settings";
import {
  isProviderUpdateActive,
  providerVersionState,
} from "@t3tools/client-runtime/provider-update";
import {
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  sessionGrantsScope,
} from "@t3tools/contracts/auth";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, ask, type Asker } from "../../ask.ts";
import { done, failure } from "../../errors.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import { createSignIn } from "./sign-in.ts";
import type { Providers, ProvidersArea, ProvidersState } from "./types.ts";
import { providerInfo } from "./view.ts";

const GONE = "This agent is not on that machine any more.";

export function createProviders(services: Asker): ProvidersArea {
  const { atoms, registry, hostLabel } = services;
  return {
    signInAgent: createSignIn(services),
    providers: (environmentId): Providers => {
      const configAtom = atoms.server.configValueAtom(environmentId);
      const sessionAtom = atoms.session.sessionStateAtom(environmentId);
      const state = createSignal<ProvidersState>({
        loading: true,
        problem: null,
        providers: [],
        locked: null,
      });
      const show = () => {
        const config = registry.get(configAtom);
        if (config === null) return;
        const session = AsyncResult.getOrElse(registry.get(sessionAtom), () => null);
        const mayManage =
          session !== null &&
          sessionGrantsScope(session, AuthProvidersManageScope) &&
          sessionGrantsScope(session, AuthSettingsWriteScope);
        const order = new Map(
          deriveProviderInstanceRows(config.settings, config.providers).map(
            ({ instanceId }, index) => [instanceId, index],
          ),
        );
        const place = (id: ProviderInstanceId) => order.get(id) ?? order.size;
        const providers = config.providers
          .map((provider) => providerInfo(provider, hostLabel(environmentId)))
          .sort((left, right) => place(left.id) - place(right.id));
        const before = state.get();
        state.set(
          keep(before, {
            loading: false,
            problem: null,
            providers: keepRows(before.providers, providers, ({ id }) => id),
            locked: mayManage
              ? null
              : "This client may only look at the agents. Pair it again with more access.",
          }),
        );
      };
      const stop = registry.subscribe(
        Atom.make((get) => [get(configAtom), get(sessionAtom)] as const),
        () => queueMicrotask(show),
      );
      show();
      const find = (id: ProviderInstanceId) =>
        registry.get(configAtom)?.providers.find(({ instanceId }) => instanceId === id);

      return {
        get: state.get,
        subscribe: state.subscribe,
        refresh: (instanceId) =>
          act(
            services,
            atoms.server.refreshProviders,
            environmentId,
            instanceId === undefined ? {} : { instanceId },
            "The agents could not be checked.",
          ),
        setEnabled: async (instanceId, enabled) => {
          const config = registry.get(configAtom);
          const provider = find(instanceId);
          if (!config || !provider) return failure(GONE);
          const { locked } = state.get();
          if (locked !== null) return failure(locked);
          const instance = config.settings.providerInstances[instanceId] ?? {
            driver: provider.driver,
          };
          // An older setting inside the agent's own part would win over the switch.
          const inner =
            typeof instance.config === "object" &&
            instance.config !== null &&
            "enabled" in instance.config
              ? { config: { ...instance.config, enabled } }
              : {};
          return act(
            services,
            atoms.server.updateSettings,
            environmentId,
            {
              patch: {},
              providerInstanceMutation: {
                operation: "upsert",
                instanceId,
                instance: { ...instance, ...inner, enabled },
              },
            },
            "The agent could not be switched.",
          );
        },
        update: async (instanceId) => {
          const provider = find(instanceId);
          if (!provider) return failure(GONE);
          const { locked } = state.get();
          if (locked !== null) return failure(locked);
          if (isProviderUpdateActive(provider))
            return failure("This agent is being updated already.");
          const { run } = providerVersionState(provider, {
            enabled: provider.enabled,
            dispatching: false,
          });
          if (run === null) return failure("T3 Code cannot update this agent itself.");
          const answer = await ask(
            services,
            atoms.server.updateProvider,
            environmentId,
            {
              provider: provider.driver,
              instanceId,
              ...(run.targetVersion === undefined ? {} : { targetVersion: run.targetVersion }),
            },
            "The agent could not be updated.",
          );
          if (!answer.ok) return answer;
          const after = answer.value.providers.find((one) => one.instanceId === instanceId);
          return after?.updateState?.status === "failed" ||
            after?.updateState?.status === "unchanged"
            ? failure(after.updateState.message ?? "The agent could not be updated.")
            : done;
        },
        close: stop,
      };
    },
  };
}
