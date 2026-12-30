/** Suggestions for the box, from T3's own trigger rules, the server's file search and the agent's skills. */
// oxlint-disable effecttsgo/global-timers, effecttsgo/global-date -- the edge between atoms and the interface
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  type ComposerTrigger,
  detectComposerTrigger,
  isTriggerAtPromptStart,
  serializeComposerFileLink,
} from "@t3tools/shared/composerTrigger";
import { type Asker, ask } from "../../ask.ts";
import { folderOf } from "../../place.ts";
import { createSignal, keep } from "../../signal.ts";
import { mentions, pullRequestMentions } from "./mentions.ts";
import { suggestCommands, suggestSkills } from "./rank.ts";
import type { SuggestArea, Suggester, Suggestion, Suggestions, SuggestTarget } from "./types.ts";

const DEBOUNCE_MS = 120;
const LIMIT = 20;
/** What a server or a list is asked for, a moment after typing. */
const LOOKED_UP: ReadonlySet<ComposerTrigger["kind"]> = new Set(["path", "pull-request"]);
const NOTHING = { at: null, items: [], pending: false, problem: null } as const;

const resultOf = ({ items, pending, problem }: Suggestions) => ({ items, pending, problem });

export function createSuggest(services: Asker): SuggestArea {
  const { atoms, registry } = services;

  /** The folder and the agent the text is for, read again each time because both can change. */
  const place = (target: SuggestTarget) => {
    const { environmentId } = target;
    const cwd = folderOf(services, target)?.cwd ?? null;
    const shell =
      "threadId" in target ? registry.get(atoms.threadShells.threadShellAtom(target)) : null;
    const instanceId: ProviderInstanceId | undefined =
      "threadId" in target ? shell?.modelSelection.instanceId : target.model.instanceId;
    const provider = registry
      .get(atoms.server.providersValueAtom(environmentId))
      ?.find((candidate) => candidate.instanceId === instanceId);
    return { cwd, provider };
  };

  return {
    suggest: (target): Suggester => {
      const { environmentId } = target;
      const state = createSignal<Suggestions>({ ...NOTHING, text: "", cursor: 0 });
      let trigger: ComposerTrigger | null = null;
      let atStart = false;
      let typed = { text: "", cursor: 0 };
      let timer: ReturnType<typeof setTimeout> | null = null;
      let asked = 0;
      let watching: { readonly key: string; readonly stop: () => void } | null = null;

      const show = (next: Omit<Suggestions, "at" | "text" | "cursor">) => {
        if (trigger === null) return;
        const { rangeStart: start, rangeEnd: end, query } = trigger;
        state.set(keep(state.get(), { ...typed, at: { start, end, query }, ...next }));
      };
      /** Skills belong to a folder; the server looks them up while someone needs them. */
      const watchSkills = () => {
        const { cwd, provider } = place(target);
        if (cwd === null || provider === undefined) return;
        const key = `${provider.instanceId}:${cwd}`;
        if (watching?.key === key) return;
        watching?.stop();
        watching = {
          key,
          stop: registry.mount(
            atoms.skillRefresh({ environmentId, instanceId: provider.instanceId, cwd }),
          ),
        };
      };
      const showSkills = () => {
        if (trigger?.kind !== "skill" && trigger?.kind !== "slash-command") return;
        const { cwd, provider } = place(target);
        if (cwd === null || provider === undefined)
          return show({ items: [], pending: false, problem: null });
        show({
          items:
            trigger.kind === "skill"
              ? suggestSkills(provider, cwd, trigger.query)
              : suggestCommands(provider, cwd, trigger.query, atStart),
          pending: false,
          problem: null,
        });
      };
      const searchFiles = async (query: string) => {
        timer = null;
        asked += 1;
        const mine = asked;
        const { cwd } = place(target);
        const named = mentions(services, target, query, Date.now());
        if (cwd === null) return show({ items: named, pending: false, problem: null });
        const found = await ask(
          services,
          atoms.searchEntries,
          environmentId,
          { cwd, query, limit: LIMIT },
          "The files of this project could not be searched.",
        );
        if (mine !== asked || trigger?.kind !== "path") return;
        show(
          found.ok
            ? {
                items: named.concat(
                  found.value.entries.map(({ path, kind }): Suggestion => {
                    const slash = path.lastIndexOf("/");
                    return {
                      id: `file:${path}`,
                      kind: kind === "directory" ? "folder" : "file",
                      label: path.slice(slash + 1),
                      description: path.slice(0, Math.max(0, slash)),
                      insert: `${serializeComposerFileLink(path)} `,
                    };
                  }),
                ),
                pending: false,
                problem: null,
              }
            : { items: named, pending: false, problem: found.message },
        );
      };

      const searchPullRequests = async (query: string) => {
        timer = null;
        asked += 1;
        const mine = asked;
        const found = await pullRequestMentions(services, target, query);
        if (mine !== asked || trigger?.kind !== "pull-request") return;
        show(
          found.ok
            ? { items: found.value, pending: false, problem: null }
            : { items: [], pending: false, problem: found.message },
        );
      };

      const stop = registry.subscribe(atoms.server.providersValueAtom(environmentId), showSkills);
      return {
        get: state.get,
        subscribe: state.subscribe,
        update: (text, cursor) => {
          typed = { text, cursor };
          const previous = trigger;
          trigger = detectComposerTrigger(text, cursor);
          if (trigger === null || !LOOKED_UP.has(trigger.kind)) {
            if (timer !== null) clearTimeout(timer);
            timer = null;
            asked += 1;
          }
          if (trigger === null) return state.set({ ...NOTHING, ...typed });
          atStart = isTriggerAtPromptStart(text, trigger);
          if (!LOOKED_UP.has(trigger.kind)) {
            watchSkills();
            return showSkills();
          }
          const query = (trigger.searchQuery ?? trigger.query).trim();
          if (
            previous?.kind === trigger.kind &&
            (previous.searchQuery ?? previous.query).trim() === query &&
            state.get().problem === null
          )
            return show(resultOf(state.get()));
          if (timer !== null) clearTimeout(timer);
          const look = trigger.kind === "path" ? searchFiles : searchPullRequests;
          timer = setTimeout(() => void look(query), DEBOUNCE_MS);
          // The old matches stay until the new ones are there, so the list does not flicker.
          show({
            items: previous?.kind === trigger.kind ? state.get().items : [],
            pending: true,
            problem: null,
          });
        },
        close: () => {
          if (timer !== null) clearTimeout(timer);
          asked += 1;
          trigger = null;
          stop();
          watching?.stop();
        },
      };
    },
  };
}
