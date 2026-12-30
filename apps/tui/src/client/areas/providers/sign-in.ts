/** Signing an agent in on its machine, from here. */
import { providerInstallStep, vendorInstallerNote } from "@t3tools/client-runtime/provider-install";
import {
  isDiscoveringSignInMethods,
  plaintextStorageQuestion,
  providerNames,
} from "@t3tools/client-runtime/provider-sign-in";
import type {
  ProviderAuthResponse,
  ProviderAuthState,
  ProviderInstallState,
} from "@t3tools/contracts/providerSetup";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { mSource } from "gt-i18n";
import { act, type Asker } from "../../ask.ts";
import { errorSentence, failure } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import type { Result } from "../../types.ts";
import type { ProvidersArea, SignIn, SignInState, SignInStep } from "./types.ts";

const PHASE = {
  idle: "idle",
  starting: "starting",
  waiting: "waiting",
  verifying: "checking",
  succeeded: "done",
  failed: "failed",
  cancelled: "cancelled",
} as const satisfies Record<ProviderAuthState["phase"], SignInState["phase"]>;

const NOTHING_ASKED = "Nothing is asked for right now.";
const FALLBACK = "The sign-in did not work. Try again.";

function stepOf(
  auth: ProviderAuthState,
  provider: ServerProvider | undefined,
  host: string,
): SignInStep | null {
  const { interaction, authorizationUrl } = auth;
  if (auth.phase !== "waiting" && auth.phase !== "starting") return null;
  switch (interaction?.type) {
    case "browser":
      return {
        kind: "browser",
        url: interaction.url,
        paste: !interaction.acceptsCallback
          ? null
          : interaction.callbackKind === "code"
            ? "code"
            : "address",
      };
    case "deviceCode":
      return { kind: "code", url: interaction.url, code: interaction.userCode };
    case "terminal":
      return { kind: "terminal", output: interaction.output };
    case "credentials":
      return { kind: "form", fields: interaction.fields };
    case "plaintextStorage": {
      const name = provider ? providerNames(provider).name : "The agent";
      return { kind: "storage", question: mSource(plaintextStorageQuestion(name, host)) };
    }
    default:
      return authorizationUrl === null
        ? null
        : { kind: "browser", url: authorizationUrl, paste: "address" };
  }
}

const megabytes = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

function installOf(
  provider: ServerProvider | undefined,
  installation: ProviderInstallState | null,
  host: string,
): SignInState["install"] {
  const none = { phase: "none", message: null, percent: null, note: null } as const;
  if (!provider) return none;
  const step = providerInstallStep(provider, installation, host, null, megabytes);
  const note = vendorInstallerNote(provider, installation);
  if (step?.kind === "running")
    return { phase: "running", message: step.status, percent: step.percent, note: null };
  if (installation?.phase === "failed")
    return { ...none, phase: "failed", message: installation.message };
  if (installation?.phase === "succeeded") return { ...none, phase: "done" };
  return { ...none, note: note === null ? null : mSource(note) };
}

export function createSignIn(services: Asker): ProvidersArea["signInAgent"] {
  const { atoms, registry, hostLabel } = services;
  return (environmentId, instanceId): SignIn => {
    const target = { environmentId, input: { instanceId } };
    const authAtom = atoms.server.providerAuthState(target);
    const installAtom = atoms.server.providerInstallState(target);
    const configAtom = atoms.server.configValueAtom(environmentId);
    const host = hostLabel(environmentId);
    const auth = () => AsyncResult.getOrElse(registry.get(authAtom), () => null);
    const state = createSignal<SignInState>({
      loading: true,
      phase: "idle",
      message: null,
      methods: [],
      step: null,
      install: { phase: "none", message: null, percent: null, note: null },
    });
    const show = () => {
      const result = registry.get(authAtom);
      const now = auth();
      const provider = registry
        .get(configAtom)
        ?.providers.find((candidate) => candidate.instanceId === instanceId);
      const install = installOf(
        provider,
        AsyncResult.getOrElse(registry.get(installAtom), () => null),
        host,
      );
      const before = state.get();
      if (now === null) {
        state.set(
          keep(
            before,
            AsyncResult.isFailure(result)
              ? {
                  ...before,
                  install,
                  loading: false,
                  phase: "failed",
                  message: errorSentence(Cause.squash(result.cause), host, FALLBACK),
                }
              : { ...before, install },
          ),
        );
        return;
      }
      state.set(
        keep(before, {
          // An agent of the registry is asked for its ways first. Without one of them it can only fail.
          loading:
            now.phase !== "failed" &&
            provider !== undefined &&
            isDiscoveringSignInMethods(provider, now),
          phase: PHASE[now.phase],
          message: now.message,
          methods: (now.methods ?? []).map(({ id, name, description, accountEmail }) => ({
            id,
            name,
            explanation: description,
            email: accountEmail ?? null,
          })),
          step: stepOf(now, provider, host),
          install,
        }),
      );
    };
    const stop = registry.subscribe(
      Atom.make((get) => [get(authAtom), get(installAtom), get(configAtom)] as const),
      () => queueMicrotask(show),
    );
    show();

    const respond = async (
      type: ProviderAuthResponse["type"],
      response: ProviderAuthResponse,
    ): Promise<Result> => {
      const now = auth();
      if (!now?.flowId || now.interaction?.type !== type) return failure(NOTHING_ASKED);
      return act(
        services,
        atoms.server.respondProviderAuth,
        environmentId,
        { instanceId, flowId: now.flowId, interactionId: now.interaction.id, response },
        FALLBACK,
      );
    };
    return {
      get: state.get,
      subscribe: state.subscribe,
      start: (methodId, browserHere = false) =>
        act(
          services,
          atoms.server.startProviderAuth,
          environmentId,
          {
            instanceId,
            // "server" lets the page call back to that machine by itself, which needs the browser on it.
            callbackMode: browserHere ? "server" : "client",
            ...(methodId === undefined ? {} : { methodId }),
          },
          FALLBACK,
        ),
      opened: async () => {
        const interaction = auth()?.interaction;
        return interaction?.type === "browser" && interaction.requiresConsent
          ? respond("browser", { type: "browser", action: "accept" })
          : { ok: true };
      },
      paste: async (text) => {
        const flowId = auth()?.flowId;
        const { step } = state.get();
        if (!flowId || step?.kind !== "browser" || step.paste === null)
          return failure(NOTHING_ASKED);
        if (text.trim() === "") return failure("Paste what the page shows.");
        return act(
          services,
          atoms.server.completeProviderAuth,
          environmentId,
          { instanceId, flowId, callbackUrl: text.trim() },
          FALLBACK,
        );
      },
      enter: (values) => respond("credentials", { type: "credentials", values }),
      type: (data) => respond("terminal", { type: "terminal", data }),
      resize: (cols, rows) =>
        respond("terminal", { type: "terminal", data: "", size: { cols, rows } }),
      allow: (allow) => respond("plaintextStorage", { type: "plaintextStorage", allow }),
      cancel: async () => {
        const flowId = auth()?.flowId;
        return flowId
          ? act(
              services,
              atoms.server.cancelProviderAuth,
              environmentId,
              { instanceId, flowId },
              "The sign-in could not be stopped.",
            )
          : failure("No sign-in is running.");
      },
      signOut: () =>
        act(
          services,
          atoms.server.logoutProviderAuth,
          environmentId,
          { instanceId },
          "Signing out did not work.",
        ),
      install: () =>
        act(
          services,
          atoms.server.startProviderInstall,
          environmentId,
          { instanceId },
          "The install could not be started.",
        ),
      cancelInstall: async () => {
        const operationId = AsyncResult.getOrElse(
          registry.get(installAtom),
          () => null,
        )?.operationId;
        return operationId
          ? act(
              services,
              atoms.server.cancelProviderInstall,
              environmentId,
              { instanceId, operationId },
              "The install could not be stopped.",
            )
          : failure("No install is running.");
      },
      close: stop,
    };
  };
}
