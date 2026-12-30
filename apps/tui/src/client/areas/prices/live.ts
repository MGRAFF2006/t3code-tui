import { AuthSettingsWriteScope, sessionGrantsScope } from "@t3tools/contracts/auth";
import type { ServerSettingsPatch } from "@t3tools/contracts/settings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, type Asker } from "../../ask.ts";
import { failure } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import { goesRound, isPrice, type PriceArea, type PricesState } from "./types.ts";

export function createPrices(services: Asker): PriceArea {
  const { atoms, registry } = services;
  return {
    prices: (environmentId) => {
      const stateAtom = Atom.make((get): PricesState => {
        const config = get(atoms.server.configValueAtom(environmentId));
        const session = get(atoms.session.sessionStateAtom(environmentId));
        if (config === null || AsyncResult.isInitial(session))
          return { loading: true, locked: null, own: [], canCountAs: false };
        const known = AsyncResult.getOrElse(session, () => null);
        const { usagePriceOverrides, usageModelAliases } = config.settings;
        const models = new Set([
          ...Object.keys(usagePriceOverrides),
          ...Object.keys(usageModelAliases),
        ]);
        return {
          loading: false,
          locked:
            known !== null && sessionGrantsScope(known, AuthSettingsWriteScope)
              ? null
              : "This client may only look at the prices. Pair it again with more access.",
          own: [...models].toSorted().map((model) => {
            const price = usagePriceOverrides[model];
            return {
              model,
              countsAs: usageModelAliases[model] ?? null,
              price: price
                ? {
                    input: price.inputCostPerMillionTokens,
                    output: price.outputCostPerMillionTokens,
                    cacheRead: price.cacheReadCostPerMillionTokens ?? null,
                    cacheWrite: price.cacheWriteCostPerMillionTokens ?? null,
                  }
                : null,
            };
          }),
          canCountAs: config.environment.capabilities.usageModelAliases === true,
        };
      });
      const state = createSignal(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) =>
        queueMicrotask(() => state.set(keep(state.get(), next))),
      );
      const write = async (patch: ServerSettingsPatch) => {
        const { locked } = registry.get(stateAtom);
        return locked === null
          ? act(
              services,
              atoms.server.updateSettings,
              environmentId,
              { patch },
              "The price could not be saved.",
            )
          : failure(locked);
      };
      /** An older server does not know aliases, and would refuse all of it. */
      const alias = (model: string, other: string | null): ServerSettingsPatch =>
        registry.get(stateAtom).canCountAs ? { usageModelAliases: { [model]: other } } : {};
      return {
        get: state.get,
        subscribe: state.subscribe,
        set: async (model, price) =>
          isPrice(price)
            ? write({
                usagePriceOverrides: {
                  [model]: {
                    inputCostPerMillionTokens: price.input,
                    outputCostPerMillionTokens: price.output,
                    ...(price.cacheRead !== null && {
                      cacheReadCostPerMillionTokens: price.cacheRead,
                    }),
                    ...(price.cacheWrite !== null && {
                      cacheWriteCostPerMillionTokens: price.cacheWrite,
                    }),
                  },
                },
                ...alias(model, null),
              })
            : failure("A price is a number, and not below 0."),
        countAs: async (model, other) => {
          const { canCountAs, own } = registry.get(stateAtom);
          if (!canCountAs)
            return failure("T3 on this machine is too old to count models together.");
          if (goesRound(own, model, other))
            return failure(`${other} already counts as ${model}, so this would go round.`);
          return write({ ...alias(model, other), usagePriceOverrides: { [model]: null } });
        },
        clear: (model) => write({ usagePriceOverrides: { [model]: null }, ...alias(model, null) }),
        close: stop,
      };
    },
  };
}
