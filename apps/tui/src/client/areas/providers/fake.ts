// oxlint-disable effecttsgo/global-date -- a plain fake outside any Effect runtime
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type {
  ProviderInfo,
  ProvidersArea,
  ProvidersState,
  SignInState,
  SignInStep,
} from "./types.ts";

const agent = (
  id: string,
  program: string,
  now: number,
  rest: Partial<ProviderInfo>,
): ProviderInfo => ({
  id: ProviderInstanceId.make(id),
  driver: id,
  name: program,
  program,
  enabled: true,
  state: "ready",
  headline: "Signed in",
  detail: null,
  email: "someone@example.com",
  version: "v1.4.0",
  checkedAt: new Date(now - 120_000).toISOString(),
  models: [],
  update: null,
  updating: null,
  updateProblem: null,
  restart: null,
  canInstall: false,
  keepsSessions: false,
  ...rest,
  account: {
    signedIn: true,
    line: "Signed in.",
    known: true,
    canSignIn: true,
    canSignOut: true,
    signOutQuestion: `This stops running threads that share this sign-in. Thread history is kept.`,
    help: null,
    ...rest.account,
  },
});

/** What another part of the fake does to the agents of a machine. */
export interface FakeRoster {
  add(environmentId: EnvironmentId, kind: string, id: ProviderInstanceId, name: string): void;
  rename(environmentId: EnvironmentId, id: ProviderInstanceId, name: string): void;
  remove(environmentId: EnvironmentId, id: ProviderInstanceId): void;
}

/** Claude can be updated, Cursor needs a sign-in, Pi is not installed and OpenCode is off. */
const agents = (now: number): ReadonlyArray<ProviderInfo> => {
  const out = { signedIn: false, line: "Sign in to use it here.", canSignOut: false };
  return [
    agent("codex", "Codex", now, {
      headline: "Signed in · ChatGPT Pro",
      models: ["GPT-6", "GPT-6-Luna"],
      version: "v0.92.0",
    }),
    agent("claudeAgent", "Claude", now, {
      headline: "Signed in · Claude Max",
      models: ["Opus 5.5", "Sonnet 5.5", "Haiku 5.5"],
      version: "v3.1.2",
      update: {
        title: "Update available",
        detail: "v3.1.2 → v3.2.0",
        command: "claude update",
        urgent: false,
        action: "Update now",
      },
    }),
    agent("cursor", "Cursor", now, {
      state: "attention",
      headline: "Not signed in",
      email: null,
      account: { ...agent("cursor", "Cursor", now, {}).account, ...out },
    }),
    agent("pi", "Pi", now, {
      state: "attention",
      headline: "Not installed",
      detail: "This provider's command-line tool wasn't found.",
      email: null,
      version: null,
      canInstall: true,
      account: {
        ...agent("pi", "Pi", now, {}).account,
        ...out,
        line: "Install Pi to sign in.",
        canSignIn: false,
      },
    }),
    agent("opencode", "OpenCode", now, {
      enabled: false,
      state: "off",
      headline: "Off",
      detail: "Turn this provider on to use it in new threads.",
      email: null,
    }),
  ];
};

const IDLE: SignInState = {
  loading: false,
  phase: "idle",
  message: null,
  methods: [],
  step: null,
  install: { phase: "none", message: null, percent: null, note: null },
};
const NOTHING_ASKED = "Nothing is asked for right now.";

export interface ProviderControls {
  /** What the next started sign-in asks for. A page with a code to enter unless something else is wanted. */
  readonly signInAsks: (step: SignInStep) => void;
}

export function fakeProviders(
  simulation: Simulation,
  now: number,
): {
  readonly area: ProvidersArea;
  readonly controls: ProviderControls;
  readonly roster: FakeRoster;
} {
  const machines = new Map<EnvironmentId, Source<ProvidersState>>();
  let asks: SignInStep = {
    kind: "code",
    url: "https://example.com/device",
    code: "WDJB-MJHT",
  };
  const machine = (environmentId: EnvironmentId) => {
    const known =
      machines.get(environmentId) ??
      createSignal<ProvidersState>({
        loading: false,
        problem: null,
        providers: agents(now),
        locked: null,
      });
    machines.set(environmentId, known);
    return known;
  };
  const change = (
    environmentId: EnvironmentId,
    id: ProviderInstanceId,
    patch: (agent: ProviderInfo) => Partial<ProviderInfo>,
  ) => {
    const state = machine(environmentId);
    state.set({
      ...state.get(),
      providers: state
        .get()
        .providers.map((one) => (one.id === id ? { ...one, ...patch(one) } : one)),
    });
    return { ok: true as const };
  };
  return {
    controls: { signInAsks: (step) => void (asks = step) },
    roster: {
      add: (environmentId, kind, id, name) => {
        const state = machine(environmentId);
        const { providers } = state.get();
        const like = providers.find(({ driver }) => driver === kind);
        const added: ProviderInfo = {
          ...agent(id, name, now, {
            state: "attention",
            headline: "Not signed in",
            email: null,
            version: like?.version ?? null,
            account: {
              signedIn: false,
              known: true,
              line: "Sign in to use it here.",
              canSignIn: true,
              canSignOut: false,
              signOutQuestion: "",
              help: null,
            },
          }),
          driver: kind,
          keepsSessions: kind === "acpRegistry",
          program: kind === "acpRegistry" ? name : (like?.program ?? name),
        };
        state.set({ ...state.get(), providers: [...providers, added] });
      },
      rename: (environmentId, id, name) => void change(environmentId, id, () => ({ name })),
      remove: (environmentId, id) => {
        const state = machine(environmentId);
        const providers = state.get().providers.filter((one) => one.id !== id);
        state.set({ ...state.get(), providers });
      },
    },
    area: {
      providers: (environmentId) => {
        const state = machine(environmentId);
        const find = (id: ProviderInstanceId) => state.get().providers.find((one) => one.id === id);
        return {
          get: state.get,
          subscribe: state.subscribe,
          refresh: () =>
            simulation.act("providers.refresh", environmentId, () => ({ ok: true as const })),
          setEnabled: (id, enabled) =>
            simulation.act("providers.setEnabled", environmentId, () =>
              change(environmentId, id, ({ account }) => ({
                enabled,
                state: !enabled ? "off" : account.signedIn ? "ready" : "attention",
                headline: !enabled ? "Off" : account.signedIn ? "Signed in" : "Not signed in",
                detail: enabled ? null : "Turn this provider on to use it in new threads.",
              })),
            ),
          update: async (id) => {
            const update = find(id)?.update;
            if (!update?.action) return fail("T3 Code cannot update this agent itself.");
            change(environmentId, id, () => ({
              updating: "Updating provider",
              updateProblem: null,
            }));
            const result = await simulation.act("providers.update", environmentId, () => ({
              ok: true as const,
            }));
            change(environmentId, id, () =>
              result.ok
                ? { updating: null, update: null, version: "v3.2.0" }
                : { updating: null, updateProblem: result.message },
            );
            return result;
          },
          close: () => {},
        };
      },
      signInAgent: (environmentId, id) => {
        const state = createSignal(IDLE);
        const finish = (action: string, kind: SignInStep["kind"], good = true) =>
          simulation.act(action, environmentId, () => {
            if (state.get().step?.kind !== kind) return fail(NOTHING_ASKED);
            if (!good) return fail("Paste what the page shows.");
            state.set({ ...IDLE, phase: "done" });
            return change(environmentId, id, ({ account }) => ({
              state: "ready",
              headline: "Signed in",
              email: "someone@example.com",
              account: { ...account, signedIn: true, canSignOut: true, line: "Signed in." },
            }));
          });
        return {
          get: state.get,
          subscribe: state.subscribe,
          start: async () => {
            state.set({ ...IDLE, phase: "starting" });
            const result = await simulation.act("signIn.start", environmentId, () => ({
              ok: true as const,
            }));
            state.set(
              result.ok
                ? { ...IDLE, phase: "waiting", step: asks }
                : { ...IDLE, phase: "failed", message: result.message },
            );
            return result;
          },
          opened: async () => ({ ok: true }),
          paste: (text) => finish("signIn.paste", "browser", text.trim() !== ""),
          enter: () => finish("signIn.enter", "form"),
          type: async () =>
            state.get().step?.kind === "terminal" ? { ok: true } : fail(NOTHING_ASKED),
          resize: async () => ({ ok: true }),
          allow: () => finish("signIn.allow", "storage"),
          cancel: () =>
            simulation.act("signIn.cancel", environmentId, () => {
              state.set({ ...IDLE, phase: "cancelled" });
              return { ok: true as const };
            }),
          signOut: () =>
            simulation.act("signIn.signOut", environmentId, () =>
              change(environmentId, id, ({ account }) => ({
                state: "attention",
                headline: "Not signed in",
                email: null,
                account: {
                  ...account,
                  signedIn: false,
                  canSignOut: false,
                  line: "Sign in to use it here.",
                },
              })),
            ),
          install: async () => {
            for (const percent of [10, 60]) {
              state.set({
                ...IDLE,
                install: {
                  phase: "running",
                  message: `Downloading ${percent / 2} MB of 50 MB.`,
                  percent,
                  note: null,
                },
              });
              const result = await simulation.act("signIn.install", environmentId, () => null);
              if (result === null) continue;
              state.set({
                ...IDLE,
                install: { ...IDLE.install, phase: "failed", message: result.message },
              });
              return result;
            }
            state.set({ ...IDLE, install: { ...IDLE.install, phase: "done" } });
            return change(environmentId, id, ({ account }) => ({
              canInstall: false,
              version: "v0.8.1",
              headline: "Not signed in",
              detail: null,
              account: { ...account, canSignIn: true, line: "Sign in to use it here." },
            }));
          },
          cancelInstall: async () => {
            state.set(IDLE);
            return { ok: true };
          },
          close: () => {},
        };
      },
    },
  };
}
