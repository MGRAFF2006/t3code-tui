import type { ProjectScript } from "@t3tools/contracts/project";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result } from "../../types.ts";
import { freeId, moved, problemWith, saved, scriptOf, suggestions } from "./list.ts";
import type { ScriptArea, ScriptsState } from "./types.ts";

const ok: Result = { ok: true };
const FIRST: ReadonlyArray<ProjectScript> = [
  { id: "test", name: "Test", command: "pnpm test", icon: "test", runOnWorktreeCreate: false },
  {
    id: "set-up",
    name: "Set up",
    command: "pnpm install\npnpm build",
    icon: "configure",
    runOnWorktreeCreate: true,
    async: false,
  },
  {
    id: "dev",
    name: "Dev server",
    command: "pnpm dev",
    icon: "play",
    runOnWorktreeCreate: false,
    stopOnSettle: true,
    previewUrl: "http://localhost:5173",
    autoOpenPreview: true,
  },
];

/** What the `t3.json` of the scoreboard offers. */
const OFFERED = [
  { name: "Lint", command: "pnpm lint", icon: "lint" },
  {
    name: "Prepare the board",
    command: "cp .env.example .env\npnpm db:reset\npnpm seed -- --bouts 12",
    icon: "configure",
    runOnWorktreeCreate: true,
    async: false,
  },
] as const;

/** A machine with three scripts, and projects that use those until they get their own. */
export function fakeScripts(simulation: Simulation): ScriptArea {
  const lists = new Map<string, ReadonlyArray<ProjectScript>>();
  const open = new Map<string, Source<ScriptsState>>();
  return {
    suggestedScripts: (environmentId, projectId) =>
      simulation.act("scripts.suggested", environmentId, () => ({
        ok: true as const,
        scripts:
          projectId === "scoreboard"
            ? suggestions(
                OFFERED,
                lists.get(`${environmentId}:${projectId}`) ??
                  lists.get(`${environmentId}:`) ??
                  FIRST,
              )
            : [],
      })),
    scripts: (environmentId, projectId) => {
      const own = `${environmentId}:${projectId ?? ""}`;
      const machine = `${environmentId}:`;
      const list = () => lists.get(own) ?? lists.get(machine) ?? FIRST;
      const read = (): ScriptsState => ({
        loading: false,
        problem: null,
        scripts: list().map(scriptOf),
        own: projectId !== undefined && lists.has(own),
        locked: null,
      });
      const state = open.get(own) ?? createSignal(read());
      open.set(own, state);
      state.set(read());
      const change = (
        action: string,
        make: () => ReadonlyArray<ProjectScript> | null,
      ): Promise<Result> =>
        simulation.act(`scripts.${action}`, environmentId, () => {
          const next = make();
          if (next === null) return fail("This script is not there any more.");
          lists.set(own, next);
          state.set(read());
          return ok;
        });
      return {
        get: state.get,
        subscribe: state.subscribe,
        save: async (id, input) => {
          const problem = problemWith(input);
          if (problem !== null) return fail(problem);
          return change("save", () => {
            const taken = new Set([...lists.values(), FIRST].flat().map((script) => script.id));
            return saved(list(), id ?? freeId(input.name, taken), id === null, input);
          });
        },
        remove: (id) =>
          change("remove", () =>
            list().some((script) => script.id === id)
              ? list().filter((script) => script.id !== id)
              : null,
          ),
        move: (id, before) => change("move", () => moved(list(), id, before)),
        useMachines: () =>
          simulation.act("scripts.useMachines", environmentId, () => {
            if (projectId === undefined) return fail("This is the list of the machine already.");
            lists.delete(own);
            state.set(read());
            return ok;
          }),
        close: () => {},
      };
    },
  };
}
