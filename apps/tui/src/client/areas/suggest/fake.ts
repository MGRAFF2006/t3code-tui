import {
  detectComposerTrigger,
  isTriggerAtPromptStart,
  serializeComposerFileLink,
} from "@t3tools/shared/composerTrigger";
import type { Simulation } from "../../fake-simulate.ts";
import { createSignal } from "../../signal.ts";
import type { SuggestArea, Suggestion, Suggestions } from "./types.ts";

const NOTHING: Suggestions = {
  text: "",
  cursor: 0,
  at: null,
  items: [],
  pending: false,
  problem: null,
};
const PATHS = [
  "src/display",
  "src/display/fit.ts",
  "src/display/name.ts",
  "src/input/keys.ts",
  "src/timer/timer.ts",
  "src/timer/timer.test.ts",
  "docs/Wettkampfregeln 2027.md",
  "README.md",
];
const SKILLS = [
  ["review", "Checks a change like a careful colleague"],
  ["release", "Builds, tags and publishes a version"],
  ["scoreboard-rules", "The judo rules the scoreboard follows"],
] as const;
const COMMANDS = [
  ["compact", "Shortens the conversation so far"],
  ["init", "Writes a first AGENTS.md"],
  ["mcp", "Lists the connected tools"],
] as const;

const PULL_REQUESTS = [
  [41, "fix(timer): keep the exact rest"],
  [43, "feat(display): names in 日本語 and Umlaute"],
  [38, "chore: update the build"],
] as const;
const NAMED: ReadonlyArray<Suggestion> = [
  {
    id: "thread:golden",
    kind: "thread",
    label: "Golden score timer drifts after a pause",
    description: "Thread",
    insert: "[Golden score timer drifts after a pause](t3-thread://v2/env-homelab/golden) ",
  },
  {
    id: "model:claudeAgent:claude-opus-5-5",
    kind: "model",
    label: "Opus 5.5",
    description: "Claude",
    insert: "model:claudeAgent/claude-opus-5-5 ",
  },
  {
    id: "project:homelab",
    kind: "project",
    label: "homelab",
    description: "/home/mathis/Projects/homelab",
    insert: `${serializeComposerFileLink("/home/mathis/Projects/homelab")} `,
  },
];

const file = (path: string): Suggestion => {
  const slash = path.lastIndexOf("/");
  return {
    id: `file:${path}`,
    kind: path === "src/display" ? "folder" : "file",
    label: path.slice(slash + 1),
    description: path.slice(0, Math.max(0, slash)),
    insert: `${serializeComposerFileLink(path)} `,
  };
};
const named =
  (kind: "skill" | "command", sign: string) =>
  ([name, description]: readonly [string, string]): Suggestion => ({
    id: `${kind}:${name}`,
    kind,
    label: `${sign}${name}`,
    description,
    insert: `${sign}${name} `,
  });

export const fakeSuggest = (simulation: Simulation): SuggestArea => ({
  suggest: ({ environmentId }) => {
    const state = createSignal(NOTHING);
    let turn = 0;
    return {
      get: state.get,
      subscribe: state.subscribe,
      update: (text, cursor) => {
        turn += 1;
        const mine = turn;
        const trigger = detectComposerTrigger(text, cursor);
        if (trigger === null) return state.set({ ...NOTHING, text, cursor });
        const query = trigger.query.toLowerCase();
        const at = { start: trigger.rangeStart, end: trigger.rangeEnd, query: trigger.query };
        const matching = <A>(items: ReadonlyArray<A>, name: (item: A) => string) =>
          items.filter((item) => name(item).toLowerCase().includes(query));
        if (trigger.kind === "pull-request")
          return state.set({
            ...NOTHING,
            text,
            cursor,
            at,
            items: PULL_REQUESTS.filter(([number, title]) =>
              `${number} ${title}`.toLowerCase().includes(query),
            ).map(([number, title]): Suggestion => ({
              id: `pull request:${number}`,
              kind: "pull request",
              label: `#${number}`,
              description: title,
              insert: `[#${number}](https://github.com/humunkulud/scoreboard/pull/${number}) `,
            })),
          });
        const skills = matching(SKILLS, ([name]) => name).map(named("skill", "$"));
        if (trigger.kind !== "path")
          return state.set({
            ...NOTHING,
            text,
            cursor,
            at,
            items:
              trigger.kind === "slash-command" && isTriggerAtPromptStart(text, trigger)
                ? [...matching(COMMANDS, ([name]) => name).map(named("command", "/")), ...skills]
                : skills,
          });
        state.set({ text, cursor, at, items: state.get().items, pending: true, problem: null });
        void simulation
          .act("suggest", environmentId, () =>
            query === ""
              ? PATHS.map(file)
              : [
                  ...matching(NAMED, ({ label }) => label),
                  ...matching(PATHS, (path) => path).map(file),
                ],
          )
          .then((found) => {
            if (mine !== turn) return;
            state.set(
              "ok" in found
                ? { ...NOTHING, text, cursor, at, problem: found.message }
                : { ...NOTHING, text, cursor, at, items: found },
            );
          });
      },
      close: () => {
        turn += 1;
      },
    };
  },
});
