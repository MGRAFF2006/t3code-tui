import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { SecretArea, SecretsState } from "./types.ts";

const ok: Result = { ok: true };
const GONE = "This source is not there any more.";
export const WRONG = "Use a 1Password reference like op://vault/item/field.";
export const isReference = (text: string) => /^op:\/\/[^/]+\/[^/]+\/[^/]+/u.test(text.trim());

/** One source that an agent uses, and an old one of a kind nobody knows any more. */
export function fakeSecrets(simulation: Simulation): SecretArea {
  const machines = new Map<string, Source<SecretsState>>();
  return {
    secrets: (environmentId) => {
      const state =
        machines.get(environmentId) ??
        createSignal<SecretsState>({
          loading: false,
          unavailable: null,
          locked: null,
          sources: [
            {
              id: "club",
              label: "Club",
              kind: "1Password",
              account: "judo-club.1password.eu",
              example: "op://vault/item/field",
              usedBy: ["Codex · OPENAI_API_KEY"],
            },
            {
              id: "old",
              label: "Old vault",
              kind: "vaultbox",
              account: null,
              example: "",
              usedBy: [],
            },
          ],
          answersRequests: true,
          storesTyped: true,
          storesReferences: true,
        });
      machines.set(environmentId, state);
      const find = (id: string) => state.get().sources.find((source) => source.id === id);
      return {
        get: state.get,
        subscribe: state.subscribe,
        save: (id, { label, account }) =>
          simulation.act("secrets.save", environmentId, () => {
            const before = id === null ? undefined : find(id);
            if (id !== null && before?.account == null) return fail(GONE);
            if (label.trim() === "") return fail("Enter a name.");
            if (!/^[a-z0-9][\w.-]*$/iu.test(account.trim()))
              return fail(
                "Enter the account of 1Password: a short name, a sign-in address or an id.",
              );
            const next = {
              id:
                id ??
                label
                  .trim()
                  .toLowerCase()
                  .replaceAll(/[^a-z0-9]+/gu, "-"),
              label: label.trim(),
              kind: "1Password",
              account: account.trim(),
              example: "op://vault/item/field",
              usedBy: before?.usedBy ?? [],
            };
            const others = state.get().sources.filter((source) => source.id !== id);
            if (others.some((source) => source.id === next.id))
              return fail("There is a source with this name already.");
            state.set({ ...state.get(), sources: [...others, next] });
            return ok;
          }),
        remove: (id) =>
          simulation.act("secrets.remove", environmentId, () => {
            if (!find(id)) return fail(GONE);
            const { sources } = state.get();
            state.set({ ...state.get(), sources: sources.filter((source) => source.id !== id) });
            return ok;
          }),
        check: (id, reference) =>
          simulation.act("secrets.check", environmentId, () =>
            find(id)?.account == null ? fail(GONE) : isReference(reference) ? ok : fail(WRONG),
          ),
        close: () => {},
      };
    },
  };
}
