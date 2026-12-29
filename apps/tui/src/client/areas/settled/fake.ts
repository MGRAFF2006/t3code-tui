import type { FakeEntry } from "../../fake-data.ts";
import type { Simulation } from "../../fake-simulate.ts";
import { createSignal } from "../../signal.ts";
import type { OlderSettled, SettledArea } from "./types.ts";

const PAGE = 25;

/** `held` are threads the server has and the overview does not show yet. */
export function fakeSettled(
  simulation: Simulation,
  held: Array<FakeEntry>,
  show: (entries: ReadonlyArray<FakeEntry>) => void,
): SettledArea {
  const older = createSignal<OlderSettled>({
    count: held.length,
    loading: false,
    problem: null,
  });
  return {
    older,
    loadOlder: async () => {
      older.set({ ...older.get(), loading: true, problem: null });
      const loaded = await simulation.act("loadOlder", null, () => {
        show(held.splice(0, PAGE));
        return { ok: true as const };
      });
      older.set({
        count: held.length,
        loading: false,
        problem: loaded.ok ? null : loaded.message,
      });
      return loaded;
    },
  };
}
