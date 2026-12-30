import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { SignInState } from "../providers/types.ts";
import { explained, reasonFor } from "./account.ts";
import type { Forge, ForgeArea, ForgeHost, ForgesState, RepositoryAccount } from "./types.ts";

const ok: Result = { ok: true };
const GONE = "This forge is not there any more.";
const host = (name: string, rest: Partial<ForgeHost>): ForgeHost => ({
  host: name,
  on: true,
  accounts: [],
  broken: [],
  chosen: null,
  active: null,
  note: null,
  variable: null,
  rules: [],
  takesRules: false,
  owners: [],
  repositories: [],
  ...rest,
});
const REPOSITORIES: Readonly<Record<string, string>> = {
  scoreboard: "judo-club/scoreboard",
  "judo-club-site": "someone/judo-club-site",
};
const START: ReadonlyArray<Forge> = [
  {
    kind: "github",
    name: "GitHub",
    state: "ready",
    line: "2.83.2 · Signed in as someone",
    detail: null,
    hosts: [
      host("github.com", {
        accounts: ["someone", "judo-club"],
        broken: ["old-account"],
        active: "someone",
        rules: [{ kind: "owner", name: "judo-club", account: "judo-club" }],
        takesRules: true,
        owners: ["someone"],
        repositories: ["judo-club/scoreboard", "someone/lab-protocols"],
      }),
    ],
    logins: [],
    token: {
      host: "github.com",
      command: "gh auth login",
      needs: "read access to code and write access to pull requests and issues",
    },
    app: {
      name: "T3 Code",
      host: "github.com",
      signedIn: false,
      overruled: false,
      installPage: "https://github.com/apps/t3-code/installations/new",
      managePage: "https://github.com/settings/apps/authorizations",
    },
  },
  {
    kind: "gitlab",
    name: "GitLab",
    state: "not signed in",
    line: "1.77.0 · Not signed in",
    detail: "Run `glab auth login` on this machine, or save a token.",
    hosts: [],
    logins: [
      {
        id: "git.club.lan",
        label: "git.club.lan token",
        explanation: null,
        example: null,
        now: { kind: "stored" },
      },
    ],
    token: { host: "gitlab.com", command: "glab auth login", needs: "the scope api" },
    app: null,
  },
  {
    kind: "bitbucket",
    name: "Bitbucket",
    state: "not signed in",
    line: "Not signed in",
    detail: null,
    hosts: [],
    logins: [
      {
        id: "email",
        label: "Email",
        explanation: "Of the Atlassian account.",
        example: "you@example.com",
        now: { kind: "text", value: "" },
      },
      {
        id: "apiToken",
        label: "API token",
        explanation: null,
        example: null,
        now: { kind: "none" },
      },
    ],
    token: null,
    app: null,
  },
];

/** What T3 would hear from GitHub: a token and the app are of `someone`. */
const fakeAnswer = (reason: ReturnType<typeof reasonFor>) =>
  explained(
    reason,
    ["off", "nothing"].includes(reason.because) ? null : (reason.account ?? "someone"),
  );

/** GitHub with two accounts and an exception, GitLab with a token of the club's server, Bitbucket with nothing. */
export function fakeForges(simulation: Simulation): ForgeArea {
  const machines = new Map<string, Source<ForgesState>>();
  const stateOf = (environmentId: string) => {
    const known =
      machines.get(environmentId) ??
      createSignal<ForgesState>({ loading: false, problem: null, locked: null, forges: START });
    machines.set(environmentId, known);
    return known;
  };
  const changeForge = (environmentId: string, kind: string, work: (forge: Forge) => Forge) => {
    const state = stateOf(environmentId);
    const { forges } = state.get();
    if (!forges.some((forge) => forge.kind === kind)) return fail(GONE);
    state.set({
      ...state.get(),
      forges: forges.map((forge) => (forge.kind === kind ? work(forge) : forge)),
    });
    return ok;
  };
  return {
    repositoryAccount: (environmentId, projectId) => {
      const repository = REPOSITORIES[projectId];
      const from = stateOf(environmentId);
      let known: { readonly of: ForgesState; readonly account: RepositoryAccount } | null = null;
      return {
        get: () => {
          const now = from.get();
          if (known?.of === now) return known.account;
          const forge = now.forges.find(({ kind }) => kind === "github");
          const account: RepositoryAccount = {
            loading: false,
            asking: false,
            problem: null,
            repository:
              repository === undefined
                ? null
                : { name: repository, host: "github.com", forge: "github", forgeName: "GitHub" },
            ...(forge && repository !== undefined
              ? fakeAnswer(reasonFor(forge, { host: "github.com", repository }, null))
              : { account: null, because: "nothing", name: "" }),
            appReaches: forge?.app?.signedIn === true ? true : null,
            pushes: repository === undefined ? null : "ssh",
          };
          known = { of: now, account };
          return account;
        },
        subscribe: from.subscribe,
        close: () => {},
      };
    },
    forges: (environmentId) => {
      const state = stateOf(environmentId);
      const change = (action: string, kind: string, work: (forge: Forge) => Forge) =>
        simulation.act(`forges.${action}`, environmentId, () =>
          changeForge(environmentId, kind, work),
        );
      const changeHost =
        (name: string, next: (now: ForgeHost) => Partial<ForgeHost>) => (forge: Forge) => ({
          ...forge,
          hosts: forge.hosts.map((one) => (one.host === name ? { ...one, ...next(one) } : one)),
        });
      return {
        get: state.get,
        subscribe: state.subscribe,
        turnHost: (kind, name, on) =>
          change(
            "turnHost",
            kind,
            changeHost(name, () => ({ on })),
          ),
        chooseAccount: (kind, name, chosen) =>
          change(
            "chooseAccount",
            kind,
            changeHost(name, () => ({ chosen })),
          ),
        setRule: (kind, name, rule, account) =>
          rule.kind === "repository" && !rule.name.includes("/")
            ? Promise.resolve(fail("Write it as owner/name."))
            : change(
                "setRule",
                kind,
                changeHost(name, ({ rules }) => ({
                  rules: [
                    ...rules.filter((one) => one.kind !== rule.kind || one.name !== rule.name),
                    ...(account === null ? [] : [{ ...rule, account }]),
                  ],
                })),
              ),
        setLogin: (kind, id, value) =>
          change("setLogin", kind, (forge) => {
            const old = forge.logins.find((login) => login.id === id);
            const isText = old?.now.kind === "text";
            const now =
              value === null
                ? isText
                  ? { kind: "text" as const, value: "" }
                  : { kind: "none" as const }
                : "source" in value
                  ? { kind: "reference" as const, ...value }
                  : isText
                    ? { kind: "text" as const, value: value.value.trim() }
                    : { kind: "stored" as const };
            const login = old ?? {
              id,
              label: `${id} token`,
              explanation: null,
              example: null,
              now,
            };
            const others = forge.logins.filter((one) => one !== old);
            // A token that is gone has no row. A field of a forge always has one.
            const isGone = value === null && forge.token !== null;
            return {
              ...forge,
              logins: isGone
                ? others
                : old
                  ? forge.logins.map((one) => (one === old ? { ...old, now } : one))
                  : [...others, login],
            };
          }),
        tokenPage: async (_kind, name) => `https://${name}/settings/tokens/new`,
        signOutApp: (kind) =>
          change("signOutApp", kind, (forge) => ({
            ...forge,
            app: forge.app && { ...forge.app, signedIn: false },
          })),
        refresh: () => {},
        close: () => {},
      };
    },
    signInForge: (environmentId, kind) => {
      const state = createSignal<SignInState>({
        loading: false,
        phase: "idle",
        message: null,
        methods: [{ id: "app", name: "T3 Code", explanation: null, email: null }],
        step: null,
        install: { phase: "none", message: null, percent: null, note: null },
      });
      const set = (next: Partial<SignInState>) => state.set({ ...state.get(), ...next });
      const nothing = async () => ok;
      return {
        get: state.get,
        subscribe: state.subscribe,
        start: () =>
          simulation.act("forges.signIn", environmentId, () => {
            set({
              phase: "waiting",
              step: { kind: "code", url: "https://github.com/login/device", code: "WDJB-MJHT" },
            });
            return ok;
          }),
        // The page was opened, and somebody approved it there.
        opened: async () => {
          changeForge(environmentId, kind, (forge) => ({
            ...forge,
            app: forge.app && { ...forge.app, signedIn: true },
          }));
          set({ phase: "done", step: null });
          return ok;
        },
        cancel: async () => {
          set({ phase: "cancelled", step: null });
          return ok;
        },
        cancelInstall: nothing,
        paste: nothing,
        enter: nothing,
        type: nothing,
        resize: nothing,
        allow: nothing,
        signOut: nothing,
        install: nothing,
        close: () => {},
      };
    },
  };
}
