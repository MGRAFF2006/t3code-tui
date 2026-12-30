import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { KeptSecret } from "../agent-settings/types.ts";
import type {
  GeneratorKind,
  GeneratorPreset,
  LimitSourceKind,
  NewService,
  Service,
  ServiceArea,
  ServicesState,
} from "./types.ts";

const ok: Result = { ok: true };
const PRESETS: ReadonlyArray<GeneratorPreset> = [
  {
    name: "OpenAI",
    kind: "openaiCompatible",
    address: "https://api.openai.com/v1",
    needsKey: true,
  },
  {
    name: "OpenRouter",
    kind: "openaiCompatible",
    address: "https://openrouter.ai/api/v1",
    needsKey: true,
  },
  { name: "Anthropic", kind: "anthropic", address: "https://api.anthropic.com/v1", needsKey: true },
  { name: "Custom (OpenAI-compatible)", kind: "openaiCompatible", address: "", needsKey: false },
];
const nameOf = (label: string, address: string) =>
  label.trim() ||
  PRESETS.find((preset) => preset.address === address)?.name ||
  (URL.parse(address)?.host ?? address);

const GENERATORS: ReadonlyArray<Service<GeneratorKind>> = [
  {
    id: "custom",
    kind: "openaiCompatible",
    name: "Club server",
    label: "Club server",
    address: "http://ollama.lan:11434/v1",
    key: { kind: "none" },
    on: true,
    problem: null,
  },
  {
    id: "openrouter",
    kind: "openaiCompatible",
    name: "OpenRouter",
    label: "",
    address: "https://openrouter.ai/api/v1",
    key: { kind: "stored" },
    on: false,
    problem: null,
  },
];
const SOURCES: ReadonlyArray<Service<LimitSourceKind>> = [
  {
    id: "cliproxy-hub.lan",
    kind: "cliproxy",
    name: "Club hub",
    label: "Club hub",
    address: "http://hub.lan:8317",
    key: { kind: "stored" },
    on: true,
    problem: null,
  },
  {
    id: "http-quota.lan",
    kind: "http",
    name: "quota.lan",
    label: "",
    address: "https://quota.lan/limits",
    key: { kind: "none" },
    on: true,
    problem: "It did not answer, refused, or sent something else than T3 reads.",
  },
];

function fakeList<Kind extends string>(
  simulation: Simulation,
  area: string,
  start: ReadonlyArray<Service<Kind>>,
  /** Why it needs a key, if it does. */
  missing: (next: NewService<Kind>, isNew: boolean) => string | null,
) {
  const machines = new Map<string, Source<ServicesState<Kind>>>();
  const gone = "This service is not there any more.";
  return (environmentId: EnvironmentId) => {
    const state =
      machines.get(environmentId) ??
      createSignal<ServicesState<Kind>>({ loading: false, locked: null, items: start });
    machines.set(environmentId, state);
    const find = (id: string) => state.get().items.find((item) => item.id === id);
    const put = (items: ReadonlyArray<Service<Kind>>) => {
      state.set({ ...state.get(), items });
      return ok;
    };
    return {
      get: state.get,
      subscribe: state.subscribe,
      find,
      save: (id: string | null, next: NewService<Kind>) =>
        simulation.act(`${area}.save`, environmentId, () => {
          const before = id === null ? undefined : find(id);
          const { items } = state.get();
          const address = next.address.trim();
          if (id !== null && !before) return fail(gone);
          if (!/^https?:\/\/\S+$/u.test(address))
            return fail("Enter an http:// or https:// address.");
          const key: KeptSecret =
            next.key === undefined
              ? before?.address === address
                ? before.key
                : { kind: "none" }
              : "value" in next.key
                ? { kind: next.key.value.trim() === "" ? "none" : "stored" }
                : { kind: "reference", ...next.key };
          const problem = key.kind === "none" ? missing({ ...next, address }, !before) : null;
          if (problem !== null) return fail(problem);
          const item: Service<Kind> = {
            id: before?.id ?? `${area}-${items.length + 1}`,
            kind: before?.kind ?? next.kind,
            name: nameOf(next.label, address),
            label: next.label.trim(),
            address,
            key,
            on: before?.on ?? true,
            problem: null,
          };
          return put(
            before ? items.map((other) => (other === before ? item : other)) : [...items, item],
          );
        }),
      setOn: (id: string, on: boolean) =>
        simulation.act(`${area}.setOn`, environmentId, () =>
          find(id)
            ? put(state.get().items.map((item) => (item.id === id ? { ...item, on } : item)))
            : fail(gone),
        ),
      remove: (id: string) =>
        simulation.act(`${area}.remove`, environmentId, () =>
          find(id) ? put(state.get().items.filter((item) => item.id !== id)) : fail(gone),
        ),
      close: () => {},
    };
  };
}

/** One generator that answers and one that is off; one source that is read and one that is broken. */
export function fakeServices(simulation: Simulation): ServiceArea {
  const generators = fakeList(simulation, "generators", GENERATORS, ({ address }) =>
    PRESETS.some((preset) => preset.needsKey && preset.address === address)
      ? "Enter the API key."
      : null,
  );
  const limitSources = fakeList(simulation, "limitSources", SOURCES, ({ kind }, isNew) =>
    kind === "http"
      ? null
      : isNew
        ? "Enter the management key."
        : "The saved key isn't sent to a new URL. Enter it again.",
  );
  return {
    generatorPresets: async () => PRESETS,
    limitSources,
    generators: (environmentId) => {
      const { find, ...list } = generators(environmentId);
      return {
        ...list,
        test: (id) =>
          simulation.act("generators.test", environmentId, () =>
            find(id)
              ? { ok: true as const, model: "small-writer" }
              : fail("This service is not there any more."),
          ),
      };
    },
    generatorModels: async (environmentId) => ({
      models: generators(environmentId)
        .get()
        .items.filter(({ on }) => on)
        .flatMap(({ id, name }) =>
          ["small-writer", "large-writer"].map((model) => ({
            selection: { instanceId: ProviderInstanceId.make(id), model },
            label: model === "small-writer" ? "Small writer" : "Large writer",
            service: name,
          })),
        ),
      problems: [],
    }),
  };
}
