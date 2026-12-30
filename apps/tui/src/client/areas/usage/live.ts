/** Limits come with the state of each server; usage is counted by each server from its agents' files. */
import {
  refreshUsage,
  refreshUsageLimits,
  usageSummaryInput,
} from "@t3tools/client-runtime/state/usage";
import {
  resolveUsageAccess,
  saveUsageAccess,
  unansweredUsageAccessRequests,
  usageAccessAgents,
  type UsageAccessPrompt,
  usageAccessPromptKey,
  usageAccessReadsSentence,
} from "@t3tools/client-runtime/state/usage-access";
import type { EnvironmentUsageStatus } from "@t3tools/client-runtime/state/usage-selection";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { AuthSettingsWriteScope, sessionGrantsScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderConsumeResetCreditOutcome } from "@t3tools/contracts/providerUsageLimits";
import { makeWindow } from "@t3tools/shared/usageFormat";
import { collectLimitAccounts, type LimitPresentations } from "@t3tools/shared/usageLimits";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { act, ask, type Asker } from "../../ask.ts";
import { done, errorSentence, failure } from "../../errors.ts";
import { createSignal, keep } from "../../signal.ts";
import type { Usage, UsageArea, UsagePeriod, UsageState } from "./types.ts";
import { countedRows, limitRows, resetsOf } from "./view.ts";

/** These words only exist in apps/web. */
const OUTCOME: Readonly<Record<ProviderConsumeResetCreditOutcome, string>> = {
  reset: "Reset applied. Your windows have cleared.",
  nothingToReset: "Nothing to reset right now.",
  noCredit: "No reset credit left.",
  alreadyRedeemed: "That credit was already redeemed.",
};
const FALLBACK = "The usage could not be counted.";

const windowOf = (days: UsagePeriod) => makeWindow(days, undefined, days === 1 ? "hour" : "day");

export function createUsage(
  services: Asker,
  environments: () => ReadonlyArray<EnvironmentId>,
): UsageArea {
  const { atoms, registry, hostLabel } = services;
  const configOf = (id: EnvironmentId) => registry.get(atoms.server.configValueAtom(id));

  return {
    usage: (firstPeriod, only): Usage => {
      const ids = only ?? environments();
      let days = firstPeriod;
      let window = windowOf(days);
      let stopReading = () => {};
      const state = createSignal<UsageState>({
        loading: true,
        refreshing: false,
        limitNotes: [],
        limits: [],
        problems: [],
        questions: [],
        days,
        ...countedRows([], window),
      });

      const presentations = (): LimitPresentations =>
        new Map(
          ids.map((id) => [
            id,
            { entry: { target: { label: hostLabel(id) } }, serverConfig: configOf(id) },
          ]),
        );
      const accessAtom = (id: EnvironmentId) =>
        Atom.make((get) => {
          const session = get(atoms.session.sessionStateAtom(id));
          return resolveUsageAccess({
            connectionPhase: get(atoms.presentations.connectionPhaseAtom(id)) ?? "offline",
            session: AsyncResult.getOrElse(session, () => null),
            hasSessionError: AsyncResult.isFailure(session),
          });
        });
      const queryOf = (id: EnvironmentId) =>
        atoms.server.usageSummary({
          environmentId: id,
          input: usageSummaryInput(window, registry.get(atoms.server.usageModelFilterAtom(id))),
        });

      let prompts: ReadonlyArray<UsageAccessPrompt> = [];
      const show = (
        machines: ReadonlyArray<EnvironmentUsageStatus & { readonly late: boolean }>,
      ) => {
        prompts = machines.flatMap(({ environmentId, label, accessRequests }) =>
          accessRequests.map(({ instanceId, driver }) => ({
            environmentId,
            environmentLabel: label,
            instanceId,
            driver,
          })),
        );
        const providers = new Map(ids.map((id) => [id, configOf(id)?.providers ?? []]));
        // oxlint-disable-next-line effecttsgo/global-date -- how far a limit is, for display
        const now = Date.now();
        state.set(
          keep(state.get(), {
            loading:
              machines.some(({ isPending }) => isPending) &&
              machines.every(({ summary }) => summary === null),
            refreshing: machines.some(({ late, isPending }) => late || isPending),
            days,
            ...limitRows(presentations(), now),
            ...countedRows(machines, window),
            problems: machines.flatMap(({ label, error }) =>
              error === null ? [] : [{ machine: label, message: error }],
            ),
            questions: prompts.map((prompt) => ({
              id: usageAccessPromptKey(prompt),
              name: usageAccessAgents([prompt], providers)[0]?.name ?? prompt.driver,
              machine: prompt.environmentLabel,
              explanation: usageAccessReadsSentence(prompt.driver),
            })),
          }),
        );
      };

      const read = () => {
        stopReading();
        const accesses = new Map(ids.map((id) => [id, accessAtom(id)]));
        const queries = new Map(ids.map((id) => [id, queryOf(id)]));
        const all = Atom.make((get) =>
          ids.map((id): EnvironmentUsageStatus & { readonly late: boolean } => {
            const access = get(accesses.get(id)!);
            const config = get(atoms.server.configValueAtom(id));
            const session = AsyncResult.getOrElse(
              get(atoms.session.sessionStateAtom(id)),
              () => null,
            );
            // Asking a server without the right to it only brings a refusal.
            const result = access.canReadDiagnostics ? get(queries.get(id)!) : null;
            const summary = result === null ? null : AsyncResult.getOrElse(result, () => null);
            const failed = result !== null && AsyncResult.isFailure(result) && !result.waiting;
            return {
              environmentId: id,
              label: hostLabel(id),
              pinned: false,
              isPending: access.isPending || (result !== null && summary === null && !failed),
              late:
                (result?.waiting ?? false) ||
                (summary?.sources.some(({ refreshing }) => refreshing === true) ?? false),
              canReadDiagnostics: access.canReadDiagnostics,
              isConnected: get(atoms.presentations.connectionPhaseAtom(id)) === "connected",
              error: failed
                ? errorSentence(Cause.squash(result.cause), hostLabel(id), FALLBACK)
                : access.error,
              summary,
              accessRequests: unansweredUsageAccessRequests({
                canAnswer: session !== null && sessionGrantsScope(session, AuthSettingsWriteScope),
                summary,
                config,
              }),
            };
          }),
        );
        stopReading = registry.subscribe(all, (machines) => queueMicrotask(() => show(machines)));
        show(registry.get(all));
      };
      read();

      return {
        get: state.get,
        subscribe: state.subscribe,
        period: (next) => {
          if (next === days) return;
          days = next;
          window = windowOf(days);
          read();
        },
        refresh: async () => {
          const connected = ids.filter(
            (id) => registry.get(atoms.presentations.connectionPhaseAtom(id)) === "connected",
          );
          if (connected.length === 0) return failure("No machine is connected right now.");
          const limits = await Promise.all([
            ...connected.map((id) =>
              refreshUsageLimits(id, () =>
                act(
                  services,
                  atoms.server.refreshProviders,
                  id,
                  { limitsOnly: true, fresh: true },
                  "The limits could not be read.",
                ),
              ),
            ),
            refreshUsage({
              registry,
              server: atoms.server,
              presentations: atoms.presentations,
              environmentIds: connected,
              input: window,
            }).then(() => done),
          ]);
          return limits.find((result) => result?.ok === false) ?? done;
        },
        useReset: async (accountId, resetId) => {
          const account = collectLimitAccounts(presentations()).find(
            ({ key }) => key === accountId,
          );
          // oxlint-disable-next-line effecttsgo/global-date -- only for the words of the choices
          const reset = account && resetsOf(account, Date.now()).find(({ key }) => key === resetId);
          if (!account?.redeem || !reset) return failure("This reset is not there any more.");
          const answer = await ask(
            services,
            atoms.server.consumeResetCredit,
            account.redeem.environmentId,
            reset.input,
            "Could not use the reset credit.",
          );
          return answer.ok
            ? { ok: true, message: answer.value.warning ?? OUTCOME[answer.value.outcome] }
            : answer;
        },
        answer: async (questionId, allow) => {
          const prompt = prompts.find(
            (candidate) => usageAccessPromptKey(candidate) === questionId,
          );
          if (!prompt) return failure("This question is answered already.");
          const problem = await saveUsageAccess(
            [prompt],
            () => allow,
            configOf,
            (target) =>
              runAtomCommand(registry, atoms.server.updateSettings, target, {
                reportFailure: false,
              }),
          );
          return problem === null
            ? done
            : failure(
                errorSentence(
                  problem.cause,
                  prompt.environmentLabel,
                  "The answer could not be saved.",
                ),
              );
        },
        close: () => stopReading(),
      };
    },
  };
}
