/** T3's own summary of the year. client-runtime reads and adds it up; machines send times and numbers, never words. */
import {
  createWrappedViewAtom,
  type WrappedMachineStatus,
} from "@t3tools/client-runtime/state/wrapped";
import type { Asker } from "../../ask.ts";
import { createSignal, keep } from "../../signal.ts";
import type { Year, YearArea, YearState } from "./types.ts";

const WHY: Readonly<Record<Exclude<WrappedMachineStatus, "ready">, string>> = {
  loading: "It is still being read.",
  offline: "It is not connected.",
  outdated: "Its T3 Code is too old for this.",
  denied: "Your access does not include its history.",
  failed: "Its history could not be read.",
};

export function createYear({ atoms, registry }: Asker): YearArea {
  const views = createWrappedViewAtom({
    presentationsAtom: atoms.presentations.presentationsAtom,
    sessionStateAtom: atoms.session.sessionStateAtom,
    server: atoms.server,
  });
  return {
    year: (): Year => {
      const view = views(new Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
      const read = (): YearState => {
        const { report, isPending, environments, accessPrompts } = registry.get(view);
        return {
          loading: isPending,
          report,
          missing: environments.flatMap(({ label, status }) =>
            status === "ready" ? [] : [{ machine: label, why: WHY[status] }],
          ),
          unasked: accessPrompts.length,
        };
      };
      const state = createSignal(read());
      const stop = registry.subscribe(view, () =>
        queueMicrotask(() => state.set(keep(state.get(), read()))),
      );
      return { get: state.get, subscribe: state.subscribe, close: stop };
    },
  };
}
