import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { FakeRoster } from "../providers/fake.ts";
import type {
  AgentField,
  AgentKind,
  AgentModel,
  AgentSettingsArea,
  AgentSettingsState,
  KeptSecret,
  NewSecret,
} from "./types.ts";

const ok: Result = { ok: true };
const GONE = "This setting is not there any more.";
const KINDS: ReadonlyArray<AgentKind> = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    note: "Codex with your ChatGPT subscription. T3 installs what it needs.",
    suggestedName: "Personal",
  },
  { id: "claudeAgent", name: "Claude", note: null, suggestedName: "Claude 2" },
  { id: "codex", name: "Codex", note: null, suggestedName: "Codex 2" },
  { id: "opencode", name: "OpenCode", note: null, suggestedName: "OpenCode" },
];
const PROGRAMS: Readonly<Record<string, string>> = {
  codex: "Codex",
  claudeAgent: "Claude",
  opencode: "OpenCode",
};

const keptOf = (secret: NewSecret): KeptSecret =>
  "value" in secret ? { kind: "stored" } : { kind: "reference", ...secret };
const model = (id: string, name: string, rest: Partial<AgentModel> = {}): AgentModel => ({
  id,
  name,
  favorite: false,
  hidden: false,
  own: false,
  ...rest,
});

function start(id: string, name: string | null): AgentSettingsState {
  const program = PROGRAMS[id.split("_")[0]!] ?? "Codex";
  const field = (rest: Pick<AgentField, "id" | "label" | "kind"> & Partial<AgentField>) => ({
    explanation: null,
    example: null,
    locked: null,
    ...rest,
  });
  return {
    loading: false,
    problem: null,
    name: name ?? program,
    program,
    fields: [
      field({
        id: "displayName",
        label: "Name",
        example: program,
        kind: { type: "text", value: name ?? "" },
      }),
      field({
        id: "usageAccess",
        label: "Show in Usage",
        explanation: "Counts its session history, and uses its sign-in to check limits.",
        kind: { type: "switch", value: true },
        usual: false,
      }),
      field({
        id: "environment.API_KEY",
        label: "API key",
        explanation: "Used in place of a sign-in. The usage is billed by the API.",
        kind: { type: "secret", now: { kind: "none" }, takesReference: true },
      }),
      field({
        id: "config.binaryPath",
        label: "Program",
        explanation: "A name, or the full path of the program on that machine.",
        example: program.toLowerCase(),
        kind: { type: "text", value: "" },
      }),
      field({
        id: "config.homePath",
        label: "Home folder",
        explanation: "Another folder keeps a second account apart from the first.",
        example: `~/.${program.toLowerCase()}`,
        kind: { type: "text", value: "" },
      }),
      field({
        id: "config.transport",
        label: "Connection",
        usual: "auto",
        kind: {
          type: "choice",
          value: "auto",
          choices: [
            { value: "auto", label: "Automatic" },
            { value: "http", label: "HTTP only" },
          ],
        },
      }),
      field({
        id: "config.browser",
        label: "Use its own browser",
        usual: true,
        kind: { type: "switch", value: true },
      }),
    ],
    arguments: null,
    variables: [
      { name: "HTTPS_PROXY", secret: false, value: "http://proxy.lan:3128", now: { kind: "none" } },
      { name: "TEAM_TOKEN", secret: true, value: "", now: { kind: "stored" } },
    ],
    models: [
      model("large", `${program} Large`, { favorite: true }),
      model("small", `${program} Small`),
      model("club-tuned", "Club tuned", { own: true }),
      model("old", `${program} Old`, { hidden: true }),
    ],
    canAddModels: true,
    removal: {
      question: name
        ? `Remove the ${name} provider?`
        : `Reset the ${program} provider to its defaults?`,
      consequence: "Its saved settings, including any custom command, will be removed.",
      onlyResets: name === null,
    },
    inProjects: [],
    locked: null,
  };
}

/** Every agent with a field of each kind, two variables and a model of each kind. */
export function fakeAgentSettings(simulation: Simulation, roster: FakeRoster): AgentSettingsArea {
  const agents = new Map<string, Source<AgentSettingsState>>();
  let added = 0;
  return {
    agentKinds: async () => KINDS,
    addAgent: (environmentId, { kind, name }) =>
      simulation.act("agentSettings.add", environmentId, () => {
        if (!KINDS.some(({ id }) => id === kind))
          return fail("T3 on this computer does not know this kind of agent.");
        if (name.trim() === "") return fail("Enter a name.");
        added += 1;
        const driver = kind === "chatgpt" ? "codex" : kind;
        const id = ProviderInstanceId.make(`${driver}_${added}`);
        roster.add(environmentId, driver, id, name.trim());
        agents.set(`${environmentId}:${id}`, createSignal(start(id, name.trim())));
        return { ok: true as const, id };
      }),
    agentSettings: (environmentId, id) => {
      const key = `${environmentId}:${id}`;
      const state = agents.get(key) ?? createSignal(start(id, null));
      agents.set(key, state);
      const act = (
        action: string,
        work: (now: AgentSettingsState) => Partial<AgentSettingsState> | string,
      ) =>
        simulation.act(`agentSettings.${action}`, environmentId, (): Result => {
          const change = work(state.get());
          if (typeof change === "string") return fail(change);
          state.set({ ...state.get(), ...change });
          return ok;
        });
      const withField = (
        { fields }: AgentSettingsState,
        fieldId: string,
        change: (field: AgentField) => AgentField["kind"] | string,
      ): Partial<AgentSettingsState> | string => {
        const field = fields.find((candidate) => candidate.id === fieldId);
        if (!field) return GONE;
        const kind = change(field);
        return typeof kind === "string"
          ? kind
          : { fields: fields.map((other) => (other === field ? { ...field, kind } : other)) };
      };
      const withModels = (models: ReadonlyArray<AgentModel>) => ({
        models: [
          ...models.filter(({ favorite }) => favorite),
          ...models.filter(({ favorite, hidden }) => !favorite && !hidden),
          ...models.filter(({ favorite, hidden }) => !favorite && hidden),
        ],
      });
      return {
        get: state.get,
        subscribe: state.subscribe,
        set: (fieldId, value) =>
          act("set", (now) => {
            const change = withField(now, fieldId, ({ kind }) =>
              kind.type === "switch" && typeof value === "boolean"
                ? { ...kind, value }
                : kind.type === "text" && typeof value === "string"
                  ? { ...kind, value: value.trim() }
                  : kind.type === "choice" && kind.choices.some((one) => one.value === value)
                    ? { ...kind, value: String(value) }
                    : "This value does not fit here.",
            );
            return typeof change === "string" || fieldId !== "displayName"
              ? change
              : { ...change, name: String(value).trim() || now.program };
          }).then((result) => {
            if (result.ok && fieldId === "displayName")
              roster.rename(environmentId, id, state.get().name);
            return result;
          }),
        setSecret: (fieldId, secret) =>
          act("setSecret", (now) =>
            withField(now, fieldId, ({ kind }) =>
              kind.type !== "secret"
                ? GONE
                : { ...kind, now: secret === null ? { kind: "none" } : keptOf(secret) },
            ),
          ),
        setArguments: () => act("setArguments", () => "This agent takes no arguments."),
        setVariable: (before, { name, secret, to }) =>
          act("setVariable", ({ variables }) => {
            const old = variables.find((variable) => variable.name === before);
            if (before !== null && !old) return "This variable is not there any more.";
            if (!/^[A-Za-z_]\w*$/u.test(name.trim())) return "Use letters, digits and _.";
            if (variables.some((other) => other !== old && other.name === name.trim()))
              return "This name is already used.";
            if (old?.secret && !to && (old.name !== name.trim() || !secret))
              return "Enter the secret again to change its name or to show it.";
            const next = {
              name: name.trim(),
              secret,
              value: secret ? "" : to && "value" in to ? to.value : (old?.value ?? ""),
              now: !secret
                ? { kind: "none" as const }
                : to
                  ? keptOf(to)
                  : (old?.now ?? { kind: "none" as const }),
            };
            return {
              variables: old
                ? variables.map((other) => (other === old ? next : other))
                : [...variables, next],
            };
          }),
        removeVariable: (name) =>
          act("removeVariable", ({ variables }) => ({
            variables: variables.filter((variable) => variable.name !== name),
          })),
        setFavorite: (modelId, favorite) =>
          act("setFavorite", ({ models }) =>
            withModels(models.map((one) => (one.id === modelId ? { ...one, favorite } : one))),
          ),
        setHidden: (ids, hidden) =>
          act("setHidden", ({ models }) =>
            withModels(
              models.map((one) => (ids.includes(one.id) && !one.own ? { ...one, hidden } : one)),
            ),
          ),
        moveModel: (modelId, to) =>
          act("moveModel", ({ models }) => {
            const from = models.findIndex((one) => one.id === modelId);
            const at = from + (to === "up" ? -1 : 1);
            const [one, other] = [models[from], models[at]];
            if (!one || !other || one.favorite !== other.favorite || one.hidden !== other.hidden)
              return "It cannot go further.";
            return {
              models: models.map((row) => (row === one ? other : row === other ? one : row)),
            };
          }),
        addModel: ({ id: slug, name }) =>
          act("addModel", ({ models }) =>
            slug.trim() === ""
              ? "Enter a model ID."
              : models.some((one) => one.id === slug.trim())
                ? "That model is already built in."
                : withModels([
                    ...models,
                    model(slug.trim(), name.trim() || slug.trim(), { own: true }),
                  ]),
          ),
        removeModel: (modelId) =>
          act("removeModel", ({ models }) =>
            models.some((one) => one.id === modelId && one.own)
              ? { models: models.filter((one) => one.id !== modelId) }
              : "Only a model that was added by hand can be removed. Hide it instead.",
          ),
        setInProject: (projectId, on) =>
          act("setInProject", ({ inProjects }) => ({
            inProjects: [
              ...inProjects.filter((one) => one.projectId !== projectId),
              ...(on === null ? [] : [{ projectId, on }]),
            ],
          })),
        remove: () =>
          simulation.act("agentSettings.remove", environmentId, () => {
            const { removal } = state.get();
            state.set(
              removal?.onlyResets
                ? start(id, null)
                : {
                    ...state.get(),
                    problem: "This agent is not on that machine any more.",
                    fields: [],
                    variables: [],
                    models: [],
                    removal: null,
                  },
            );
            if (removal?.onlyResets !== true) roster.remove(environmentId, id);
            return { ok: true as const, note: null };
          }),
        close: () => {},
      };
    },
  };
}
