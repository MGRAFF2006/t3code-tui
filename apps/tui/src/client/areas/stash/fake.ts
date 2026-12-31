import type { FakeDraft } from "../../fake-open.ts";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal } from "../../signal.ts";
import type { StashArea, Stashed } from "./types.ts";

export function fakeStash(simulation: Simulation, now: number): StashArea {
  const stash = createSignal<ReadonlyArray<Stashed>>([]);
  let count = 0;
  const without = (id: string) => stash.get().filter((entry) => entry.id !== id);
  return {
    stash,
    stashDraft: (draft, environmentId) =>
      simulation.act("stashDraft", null, () => {
        const text = draft.get();
        const attachments = draft.attachments.get();
        if (text.trim() === "" && attachments.length === 0)
          return fail("There is nothing to put aside.");
        count += 1;
        const id = `stash-${count}`;
        stash.set([{ id, environmentId, text, attachments, at: now + count }, ...stash.get()]);
        (draft as FakeDraft).clear();
        return { ok: true as const };
      }),
    stashOthers: () => 0,
    unstash: (id, draft) =>
      simulation.act("unstash", null, () => {
        const entry = stash.get().find((candidate) => candidate.id === id);
        if (!entry) return fail("It is not put aside any more.");
        if (draft.get() !== "" || draft.attachments.get().length > 0)
          return fail("Send or clear what you typed first.");
        stash.set(without(id));
        (draft as FakeDraft).put(entry.text, entry.attachments);
        return { ok: true as const };
      }),
    dropStash: (id) =>
      simulation.act("dropStash", null, () => {
        if (without(id).length === stash.get().length) return fail("It is not put aside any more.");
        stash.set(without(id));
        return { ok: true as const };
      }),
  };
}
