import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result } from "../../types.ts";
import { goesRound, isPrice, type OwnPrice, type PriceArea, type PricesState } from "./types.ts";

const ok: Result = { ok: true };

/** No price of one's own at the start. What is set does not change the made-up costs. */
export function fakePrices(simulation: Simulation): PriceArea {
  const machines = new Map<string, Source<PricesState>>();
  return {
    prices: (environmentId) => {
      const state =
        machines.get(environmentId) ??
        createSignal<PricesState>({ loading: false, locked: null, own: [], canCountAs: true });
      machines.set(environmentId, state);
      const put = (model: string, next: OwnPrice | null) => {
        const others = state.get().own.filter((one) => one.model !== model);
        state.set({ ...state.get(), own: next ? [...others, next] : others });
        return ok;
      };
      return {
        get: state.get,
        subscribe: state.subscribe,
        set: (model, price) =>
          simulation.act("prices.set", environmentId, () =>
            isPrice(price)
              ? put(model, { model, price, countsAs: null })
              : fail("A price is a number, and not below 0."),
          ),
        countAs: (model, other) =>
          simulation.act("prices.countAs", environmentId, () =>
            goesRound(state.get().own, model, other)
              ? fail(`${other} already counts as ${model}, so this would go round.`)
              : put(model, { model, price: null, countsAs: other }),
          ),
        clear: (model) => simulation.act("prices.clear", environmentId, () => put(model, null)),
        close: () => {},
      };
    },
  };
}
