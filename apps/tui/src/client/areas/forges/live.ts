import {
  accountRuleChange,
  type HostAccountSettings,
  hostAccountsUpdate,
} from "@t3tools/client-runtime/source-control-accounts";
import {
  projectRepositoryOn,
  readHostCredentialSettings,
  sourceControlClients,
  sourceControlProviderName,
} from "@t3tools/client-runtime/source-control-clients";
import {
  hostTokenCredential,
  settleCredential,
  sourceControlCredentials,
} from "@t3tools/client-runtime/source-control-credentials";
import { settingSecretSources } from "@t3tools/client-runtime/secret-request";
import {
  createEnvironmentRpcQueryAtomFamily,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  sessionGrantsScope,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import type { ServerConfig } from "@t3tools/contracts/server";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type { ServerSettingsPatch } from "@t3tools/contracts/settings";
import type { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import * as Cause from "effect/Cause";
import * as Equal from "effect/Equal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { ask, type Asker } from "../../ask.ts";
import { done, errorSentence, failure, onlyRead } from "../../errors.ts";
import { createWrites } from "../../ordered-writes.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Result } from "../../types.ts";
import { draftOf } from "../agent-settings/view.ts";
import type { SignIn, SignInState } from "../providers/types.ts";
import { explained, pushWay, reasonFor } from "./account.ts";
import type { ForgeArea, ForgesState, RepositoryAccount } from "./types.ts";
import { forgesOf } from "./view.ts";

/** Only GitHub can say it so far, and a T3 from before this cannot at all. */
const isNotTold = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "reason" in error &&
  error.reason === "provider-unsupported";

type Choice = HostAccountSettings["choice"];
const GONE = "This forge is not there any more.";
const NOT_SAVED = "This could not be saved.";
/** A host as it is typed: `https://git.example.com/` too. */
const hostOf = (typed: string): string | null => {
  const text = typed.trim().toLowerCase();
  const host = URL.canParse(text) ? new URL(text).host : text;
  return /^[a-z0-9.-]+(?::\d+)?$/u.test(host) ? host : null;
};

export function createForges(services: Asker): ForgeArea {
  const { atoms, registry, hostLabel } = services;
  const discoveryOf = (environmentId: EnvironmentId) =>
    atoms.sourceControl.discovery({ environmentId, input: {} });
  /** What was signed in or out has to be looked for on the machine again. */
  const lookAgain = (environmentId: EnvironmentId) => registry.refresh(discoveryOf(environmentId));

  const no = async (): Promise<Result> => failure("This sign-in does not need that.");
  const ok = async (): Promise<Result> => done;

  /** Whether T3's app gets at a repository. null: nobody is signed in with it, or it is not known yet. */
  const appReachesAtom = Atom.family((key: string) => {
    const [environmentId, host, repository] = JSON.parse(key) as [EnvironmentId, string, string];
    return Atom.make((get): boolean | null => {
      const forge = get(forgesAtom(environmentId)).forges.find(({ app }) => app?.host === host);
      const kind = forge && sourceControlClients.find(forge.kind)?.kind;
      if (forge?.app?.signedIn !== true || !kind) return null;
      const access = AsyncResult.getOrElse(
        get(
          atoms.sourceControl.appAccess({
            environmentId,
            input: { provider: kind, host, repository },
          }),
        ),
        () => null,
      );
      return access === null || access.status === "signed-out" ? null : access.status === "covered";
    });
  });
  /** Changes with everything that can make T3 act as somebody else. Of a secret only its marker stands here. */
  const choicesAtom = Atom.family((key: string) => {
    const [environmentId] = JSON.parse(key) as [EnvironmentId];
    return Atom.make((get) =>
      JSON.stringify([
        get(atoms.server.configValueAtom(environmentId))?.settings.sourceControlHosts,
        get(appReachesAtom(key)),
      ]),
    );
  });
  /** T3 takes the sign-in that it would use for the repository and asks the forge whose it is. It keeps that for minutes. */
  const identityOf = createEnvironmentRpcQueryAtomFamily(atoms.runtime, {
    label: "tui:acts-as",
    tag: WS_METHODS.pullRequestsRoutingIdentity,
    staleTimeMs: 60_000,
    refreshTrigger: ({ environmentId, input: { host, repository = "" } }) =>
      choicesAtom(JSON.stringify([environmentId, host, repository])),
  });
  const forgesAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get): ForgesState => {
      const nothing = { loading: true, problem: null, locked: null, forges: [] };
      const config = get(atoms.server.configValueAtom(environmentId));
      const session = get(atoms.session.sessionStateAtom(environmentId));
      if (config === null || AsyncResult.isInitial(session)) return nothing;
      const answer = get(discoveryOf(environmentId));
      const found = AsyncResult.getOrElse(answer, () => null);
      if (found === null)
        return answer._tag === "Failure"
          ? {
              ...nothing,
              loading: false,
              problem: errorSentence(
                squashAtomCommandFailure(answer),
                hostLabel(environmentId),
                "The forges could not be checked.",
              ),
            }
          : nothing;
      const known = AsyncResult.getOrElse(session, () => null);
      const may = (scope: Parameters<typeof sessionGrantsScope>[1]) =>
        known !== null && sessionGrantsScope(known, scope);
      return {
        loading: false,
        problem: null,
        locked:
          may(AuthSettingsWriteScope) && may(AuthProvidersManageScope)
            ? null
            : onlyRead(hostLabel(environmentId)),
        forges: forgesOf(
          {
            environmentId,
            label: hostLabel(environmentId),
            machine: "server",
            online: true,
            serverConfig: config,
          },
          found,
          get(atoms.projects.projectsAtom)
            .filter((project) => project.environmentId === environmentId)
            .map(({ repositoryIdentity }) => repositoryIdentity),
        ),
      };
    }),
  );
  return {
    repositoryAccount: (environmentId, projectId) => {
      const nobody = {
        repository: null,
        account: null,
        asking: false,
        problem: null,
        because: "nothing",
        name: "",
        appReaches: null,
        pushes: null,
      } as const;
      const accountAtom = Atom.make((get): RepositoryAccount => {
        const identity = get(
          atoms.projects.projectAtom({ environmentId, projectId }),
        )?.repositoryIdentity;
        const definition = identity?.provider && sourceControlClients.find(identity.provider);
        const target = definition ? projectRepositoryOn(definition.kind, identity) : null;
        if (!identity || !definition || !target) return { loading: false, ...nobody };
        const { loading, forges } = get(forgesAtom(environmentId));
        const forge = forges.find(({ kind }) => kind === definition.kind);
        const { host, repository } = target;
        const appReaches = get(appReachesAtom(JSON.stringify([environmentId, host, repository])));
        const asked = get(identityOf({ environmentId, input: { host, repository } }));
        const told = asked._tag === "Success" ? asked.value.viewer : null;
        const error = asked._tag === "Failure" ? Cause.squash(asked.cause) : null;
        const reason = forge
          ? reasonFor(forge, { host, repository }, appReaches)
          : ({ account: null, because: "nothing", name: host } as const);
        return {
          ...nobody,
          asking: asked._tag === "Initial" || asked.waiting,
          problem:
            error === null || isNotTold(error) || reason.because === "off"
              ? null
              : errorSentence(error, hostLabel(environmentId), `T3 could not ask ${host}.`),
          loading,
          repository: {
            name: repository,
            host,
            forge: definition.kind,
            forgeName: forge?.name ?? sourceControlProviderName(definition.kind),
          },
          ...explained(reason, told),
          appReaches,
          pushes: pushWay(identity.locator.remoteUrl),
        };
      });
      const state = createSignal(registry.get(accountAtom));
      const close = registry.subscribe(accountAtom, (next) =>
        queueMicrotask(() => state.set(keep(state.get(), next))),
      );
      return { get: state.get, subscribe: state.subscribe, close };
    },
    forges: (environmentId) => {
      const stateAtom = forgesAtom(environmentId);
      const state = createSignal(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) =>
        queueMicrotask(() => {
          const before = state.get();
          state.set(
            keep(before, {
              ...next,
              forges: keepRows(before.forges, next.forges, ({ kind }) => kind),
            }),
          );
        }),
      );
      const { inOrder, write } = createWrites(services, environmentId, NOT_SAVED);
      const blocked = (kind: string) => (config: ServerConfig) => {
        const { managedPolicy } = config;
        if (isManagedSettingPath(managedPolicy, `sourceControlHosts.${kind}`))
          return `Managed by ${managedPolicy?.organization ?? "an owner"}.`;
        return registry.get(stateAtom).locked;
      };
      const put = async (
        kind: SourceControlProviderKind,
        patch: ServerSettingsPatch,
        isThere: (config: ServerConfig) => boolean,
      ) => {
        const result = await write(patch, isThere);
        if (result.ok) lookAgain(environmentId);
        return result;
      };
      const changeHost = (
        kind: string,
        host: string,
        change: (
          choice: Choice,
        ) => Parameters<typeof hostAccountsUpdate>[3] extends (choice: Choice) => infer Change
          ? Change
          : never,
      ) =>
        inOrder(blocked(kind), async ({ settings }) => {
          const definition = sourceControlClients.find(kind);
          if (!definition) return failure(GONE);
          const patch = hostAccountsUpdate(settings, definition.kind, host, change);
          const wanted = (
            patch.sourceControlHosts?.[definition.kind] as { readonly hosts?: unknown } | undefined
          )?.hosts;
          return put(definition.kind, patch, (config) =>
            Equal.equals(
              readHostCredentialSettings(config.settings, definition.kind).hosts,
              wanted,
            ),
          );
        });
      return {
        get: state.get,
        subscribe: state.subscribe,
        turnHost: (kind, host, enabled) => changeHost(kind, host, () => ({ enabled })),
        chooseAccount: (kind, host, account) => changeHost(kind, host, () => ({ account })),
        setRule: (kind, host, { kind: what, name }, account) => {
          const isRepository = /^[^/\s]+(?:\/[^/\s]+)+$/u.test(name.trim());
          if (what === "repository" ? !isRepository : !/^\S+$/u.test(name.trim()))
            return Promise.resolve(
              failure(
                what === "repository" ? "Write it as owner/name." : "Write the name of the owner.",
              ),
            );
          return changeHost(kind, host, (choice) =>
            accountRuleChange(choice, what, name.trim(), account),
          );
        },
        setLogin: (kind, id, value) =>
          inOrder(blocked(kind), async (config) => {
            const definition = sourceControlClients.find(kind);
            if (!definition) return failure(GONE);
            const { settings } = config;
            const host = definition.credentials ? hostOf(id) : null;
            if (definition.credentials && host === null)
              return failure("Write the address like git.example.com.");
            const login =
              host === null
                ? sourceControlCredentials(settings, definition).find((one) => one.id === id)
                : hostTokenCredential(settings, definition, host);
            if (!login) return failure(GONE);
            let patch: ServerSettingsPatch | null;
            if (value === null) patch = login.patch("")(settings);
            else {
              if (!login.secret && "source" in value)
                return failure("This is no secret. Write it down.");
              const settled = settleCredential(
                login,
                draftOf(value),
                settingSecretSources(config, login.saved),
                true,
              );
              if ("problem" in settled) return failure(settled.problem);
              patch = settled.patch?.(settings) ?? null;
            }
            if (patch === null) return done;
            const isSet = (now: ServerConfig) => {
              const one =
                host === null
                  ? sourceControlCredentials(now.settings, definition).find(
                      (each) => each.id === id,
                    )
                  : hostTokenCredential(now.settings, definition, host);
              return one !== undefined && (one.stored || (one.saved ?? "") !== "");
            };
            return put(definition.kind, patch, (now) => isSet(now) === (value !== null));
          }),
        tokenPage: async (kind, typed) => {
          const host = hostOf(typed);
          const credentials = sourceControlClients.find(kind)?.credentials;
          return host === null ? null : (credentials?.newTokenUrl(host) ?? null);
        },
        signOutApp: (kind) =>
          inOrder(blocked(kind), async ({ settings }) => {
            const definition = sourceControlClients.find(kind);
            const host = definition?.credentials?.appSignIn?.hosts[0];
            if (!definition || host === undefined) return failure(GONE);
            const { signIns } = readHostCredentialSettings(settings, definition.kind);
            return put(
              definition.kind,
              // The whole map. The others come back as markers, which keep what is stored.
              {
                sourceControlHosts: { [definition.kind]: { signIns: { ...signIns, [host]: "" } } },
              },
              (config) =>
                (readHostCredentialSettings(config.settings, definition.kind).signIns[host] ??
                  "") === "",
            );
          }),
        refresh: () => lookAgain(environmentId),
        close: stop,
      };
    },
    signInForge: (environmentId, kind): SignIn => {
      const definition = sourceControlClients.find(kind);
      const app = definition?.credentials?.appSignIn;
      const input = definition &&
        app?.hosts[0] !== undefined && { provider: definition.kind, host: app.hosts[0] };
      const state = createSignal<SignInState>({
        loading: false,
        phase: "idle",
        message: null,
        methods: app ? [{ id: "app", name: app.appName, explanation: null, email: null }] : [],
        step: null,
        install: { phase: "none", message: null, percent: null, note: null },
      });
      const set = (next: Partial<SignInState>) =>
        queueMicrotask(() => state.set({ ...state.get(), ...next }));
      /** A newer try, or a cancel, owns what is shown by then. */
      let attempt = 0;
      const cancel = async (): Promise<Result> => {
        attempt += 1;
        set({ phase: "cancelled", step: null, message: null });
        if (!input) return done;
        const answer = await ask(
          services,
          atoms.sourceControl.cancelSignIn,
          environmentId,
          input,
          "The sign-in could not be stopped.",
        );
        return answer.ok ? done : answer;
      };
      return {
        get: state.get,
        subscribe: state.subscribe,
        start: async () => {
          if (!input) return failure("T3 has no app of its own for this forge.");
          const mine = (attempt += 1);
          set({ phase: "starting", message: null, step: null });
          const started = await ask(
            services,
            atoms.sourceControl.startSignIn,
            environmentId,
            input,
            "The sign-in could not begin.",
          );
          if (mine !== attempt) return done;
          if (!started.ok) {
            set({ phase: "failed", message: started.message });
            return started;
          }
          const { verificationUri, userCode } = started.value;
          set({ phase: "waiting", step: { kind: "code", url: verificationUri, code: userCode } });
          void ask(
            services,
            atoms.sourceControl.waitForSignIn,
            environmentId,
            input,
            "The sign-in did not work.",
          ).then((finished) => {
            if (mine !== attempt) return;
            set(
              finished.ok
                ? { phase: "done", step: null, message: null }
                : { phase: "failed", step: null, message: finished.message },
            );
            if (finished.ok) lookAgain(environmentId);
          });
          return done;
        },
        cancel,
        opened: ok,
        cancelInstall: ok,
        paste: no,
        enter: no,
        type: no,
        resize: no,
        allow: no,
        signOut: no,
        install: no,
        close: () => {
          const { phase } = state.get();
          if (phase === "waiting" || phase === "starting") void cancel();
        },
      };
    },
  };
}
