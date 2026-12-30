import {
  configuredSecretSources,
  pastedSecretNameProblem,
  pastedSecretReference,
  secretRequestFailureMessage,
  secretRequestReference,
} from "@t3tools/client-runtime/secret-request";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  sessionGrantsScope,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { SecretProviderId } from "@t3tools/contracts/secretReference";
import type { ServerConfig } from "@t3tools/contracts/server";
import { type SecretProviderConfig, SecretProviderKind } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, ask, type Asker } from "../../ask.ts";
import { done, failure, notConnected } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import type { ThreadRef } from "../../types.ts";
import type { SecretActions, SecretArea, SecretsState } from "./types.ts";
import { usersOf } from "./uses.ts";

const GONE = "This source is not there any more.";
const ONE_PASSWORD = SecretProviderKind.make("one_password");
const LONGEST_LABEL = 64;
const isId = Schema.is(SecretProviderId);
/** What `op --account` takes. The server has the last word when it is saved. */
const ACCOUNT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$/u;
const accountOf = ({ kind, config }: SecretProviderConfig): string | null =>
  kind === ONE_PASSWORD &&
  typeof config === "object" &&
  config !== null &&
  "account" in config &&
  typeof config.account === "string" &&
  ACCOUNT.test(config.account)
    ? config.account
    : null;

const isOn = (config: ServerConfig) => config.featureFlags?.secretProviders === true;
const sourceOf = (config: ServerConfig | null, id: string) =>
  config
    ? configuredSecretSources(config.settings.secretProviders).find((source) => source.id === id)
    : undefined;

/** The id T3's web app gives it (`SecretProviderDialog.logic.ts`), so that one added again fits the settings that name it. */
function newId(label: string, taken: ReadonlySet<string>): SecretProviderId | null {
  const word = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "")
    .slice(0, LONGEST_LABEL)
    .replace(/-$/u, "");
  if (isId(word)) return taken.has(word) ? null : word;
  for (let count = 1; ; count += 1) {
    const id = count === 1 ? "one-password" : `one-password-${count}`;
    if (!taken.has(id)) return SecretProviderId.make(id);
  }
}

export function createSecrets(services: Asker): SecretArea {
  const { atoms, registry } = services;
  return {
    secrets: (environmentId) => {
      const configAtom = atoms.server.configValueAtom(environmentId);
      const sessionAtom = atoms.session.sessionStateAtom(environmentId);
      const stateAtom = Atom.make((get): SecretsState => {
        const config = get(configAtom);
        const session = get(sessionAtom);
        if (config === null || AsyncResult.isInitial(session))
          return {
            loading: true,
            unavailable: null,
            locked: null,
            sources: [],
            answersRequests: false,
            storesTyped: false,
            storesReferences: false,
          };
        const known = AsyncResult.getOrElse(session, () => null);
        const may = (scope: Parameters<typeof sessionGrantsScope>[1]) =>
          known !== null && sessionGrantsScope(known, scope);
        const manages = may(AuthProvidersManageScope);
        const on = isOn(config);
        const { settings } = config;
        const readable = configuredSecretSources(settings.secretProviders);
        const usable = on && manages && readable.length > 0;
        return {
          loading: false,
          unavailable: on ? null : "T3 on this machine cannot read secrets from elsewhere.",
          locked:
            manages && may(AuthSettingsWriteScope)
              ? null
              : "This client may not manage secrets there. Pair it again with more access.",
          sources: Object.entries(settings.secretProviders).map(([id, provider]) => ({
            id,
            label: provider.label,
            kind: provider.kind === ONE_PASSWORD ? "1Password" : provider.kind,
            account: accountOf(provider),
            example: readable.find((source) => source.id === id)?.referencePlaceholder ?? "",
            usedBy: usersOf(settings, id),
          })),
          answersRequests: usable && config.secretRequestReferences === true,
          storesTyped: config.pastedSecretFiles === true,
          storesReferences: usable && config.pastedSecretReferences === true,
        };
      });
      const state = createSignal(registry.get(stateAtom));
      const stop = registry.subscribe(stateAtom, (next) =>
        queueMicrotask(() => state.set(keep(state.get(), next))),
      );
      const now = () => registry.get(configAtom);
      const refused = () => state.get().unavailable ?? state.get().locked;
      return {
        get: state.get,
        subscribe: state.subscribe,
        save: async (id, { label: typed, account: wanted }) => {
          const config = now();
          const problem = refused();
          if (config === null || problem !== null) return failure(problem ?? GONE);
          const label = typed.trim();
          if (label === "") return failure("Enter a name.");
          if (label.length > LONGEST_LABEL)
            return failure(`A name has at most ${LONGEST_LABEL} letters.`);
          const provider: SecretProviderConfig = {
            kind: ONE_PASSWORD,
            label,
            config: { account: wanted.trim() },
          };
          if (accountOf(provider) === null)
            return failure(
              "Enter the account of 1Password: a short name, a sign-in address or an id.",
            );
          const { secretProviders } = config.settings;
          const before = id === null ? undefined : secretProviders[id as SecretProviderId];
          if (id !== null && before?.kind !== ONE_PASSWORD) return failure(GONE);
          const key =
            id === null
              ? newId(label, new Set(Object.keys(secretProviders)))
              : (id as SecretProviderId);
          if (key === null) return failure("There is a source with this name already.");
          return act(
            services,
            atoms.server.updateSettings,
            environmentId,
            { patch: { secretProviders: { [key]: provider } } },
            "The source could not be saved.",
          );
        },
        remove: async (id) => {
          const problem = refused();
          if (problem !== null) return failure(problem);
          if (!now()?.settings.secretProviders[id as SecretProviderId]) return failure(GONE);
          return act(
            services,
            atoms.server.updateSettings,
            environmentId,
            { patch: { secretProviders: { [id]: null } } },
            "The source could not be removed.",
          );
        },
        check: async (id, text) => {
          const config = now();
          const source = sourceOf(config, id);
          if (!source) return failure(refused() ?? GONE);
          if (config?.environment.capabilities.secretSourceCheck !== true)
            return failure("T3 on this machine is too old to check a source.");
          const reference = secretRequestReference(source, text);
          if (reference === undefined) return failure(source.invalidReferenceMessage);
          const answer = await ask(
            services,
            atoms.server.checkSecretSource,
            environmentId,
            { source: reference },
            "The source could not be checked.",
          );
          if (!answer.ok) return answer;
          return answer.value._tag === "Resolved" ? done : failure(answer.value.detail);
        },
        close: stop,
      };
    },
  };
}

/** What a thread does with secrets. `answer` sends the reply to a request, with its rules. */
export function secretActions(
  { atoms, registry, hostLabel }: Asker,
  { environmentId, threadId }: ThreadRef,
  answer: (
    id: string,
    source: NonNullable<ReturnType<typeof sourceOf>>,
    reference: string,
  ) => ReturnType<SecretActions["answerSecretFrom"]>,
): SecretActions {
  const sourceIn = (machine: EnvironmentId, id: string) =>
    sourceOf(registry.get(atoms.server.configValueAtom(machine)), id);
  return {
    answerSecretFrom: async (id, sourceId, reference) => {
      const source = sourceIn(environmentId, sourceId);
      if (!source) return failure(GONE);
      return secretRequestReference(source, reference) === undefined
        ? failure(source.invalidReferenceMessage)
        : answer(id, source, reference);
    },
    storeSecret: async (typed, from) => {
      const name = typed.trim();
      if (pastedSecretNameProblem(name, []) !== null)
        return failure(
          "Name it like a variable: letters, digits and _, not beginning with a digit.",
        );
      let input;
      if ("value" in from) {
        if (from.value.trim() === "") return failure("Enter the secret.");
        input = { threadId, value: from.value.trim() };
      } else {
        const source = sourceIn(environmentId, from.source);
        if (!source) return failure(GONE);
        const reference = secretRequestReference(source, from.reference);
        if (reference === undefined) return failure(source.invalidReferenceMessage);
        input = { threadId, reference };
      }
      const host = hostLabel(environmentId);
      if (registry.get(atoms.presentations.connectionPhaseAtom(environmentId)) !== "connected")
        return failure(notConnected(host));
      const stored = await runAtomCommand(
        registry,
        atoms.server.storePastedSecret,
        { environmentId, input },
        { reportFailure: false, reportDefect: false },
      );
      if (stored._tag === "Success")
        return { ok: true, text: pastedSecretReference(name, stored.value.file) };
      // Any other error could repeat what was typed, so only T3's own words for this get through.
      return failure(
        isAtomCommandInterrupted(stored)
          ? notConnected(host)
          : secretRequestFailureMessage(squashAtomCommandFailure(stored)),
      );
    },
  };
}
