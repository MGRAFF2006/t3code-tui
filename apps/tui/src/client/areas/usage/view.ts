/** Limits and counted usage of several machines, as rows. */
import {
  type EnvironmentUsageStatus,
  mergeAnsweredUsage,
} from "@t3tools/client-runtime/state/usage-selection";
import { getProviderClient } from "@t3tools/client-runtime/provider-clients";
import type { UsageProviderKind, UsageSummaryInput } from "@t3tools/contracts/usage";
import { enumerateDays, enumerateHourStarts } from "@t3tools/shared/usageFormat";
import {
  collectHttpQuotaSources,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitAccount,
  type LimitPresentations,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
} from "@t3tools/shared/usageLimits";
import { collectLimitNotices, resetCreditChoices } from "@t3tools/shared/usageLimitsCopy";
import { isModelCostUnknown } from "@t3tools/shared/usageMerge";
import type { AccountLimits, UsageState } from "./types.ts";

/** The kinds of counted usage are named a little differently from the agents. */
const agentName = (kind: UsageProviderKind) =>
  getProviderClient(kind === "claude" ? "claudeAgent" : kind)?.label ?? kind;

export const resetsOf = (account: LimitAccount, now: number) =>
  account.redeem === null || account.limits.resetCredits === undefined
    ? []
    : resetCreditChoices(account.limits.resetCredits, account.redeem.input, now);

export function limitRows(
  presentations: LimitPresentations,
  now: number,
): Pick<UsageState, "limits" | "limitNotes"> {
  const limits = collectLimitAccounts(presentations).map((account): AccountLimits => {
    const [pool] = collectLimitPools([account], now);
    const windows = pool === undefined ? [] : displayLimitWindows(pool);
    return {
      id: account.key,
      driver: account.driver,
      name: account.displayName ?? getProviderClient(account.driver)?.label ?? account.driver,
      email: account.email ?? null,
      plan: account.plan ?? null,
      machines: account.environments.map(({ label }) => label),
      source: account.sourceLabel,
      checkedAt: account.limits.checkedAt,
      windows: windows.flatMap(({ label, members }) =>
        members.map(({ window }) => ({
          id: window.id,
          label,
          used: 100 - remainingPercent(window),
          left: remainingPercent(window),
          resetsAt: window.resetsAt ?? null,
          pace: paceOf(window, now),
          evenLeft: paceRemainingPercent(window, now),
        })),
      ),
      resets: resetsOf(account, now)
        .filter(({ availableCount }) => availableCount > 0)
        .map(({ key, summary, confirmDescription, availableCount }) => ({
          id: key,
          summary,
          question: confirmDescription,
          available: availableCount,
        })),
    };
  });
  const quotas = collectHttpQuotaSources(presentations).flatMap(
    ({ key, id, label: source, checkedAt, quotaAccounts = [] }) =>
      quotaAccounts.map((account): AccountLimits => ({
        id: `${key}:${account.id}`,
        driver: "",
        name: account.label,
        email: null,
        plan: null,
        machines: [...presentations.values()]
          .filter(({ serverConfig }) =>
            serverConfig?.usageLimitSources?.some((reading) => reading.id === id),
          )
          .map(({ entry }) => entry.target.label),
        source,
        checkedAt,
        windows: account.windows.map((window) => ({
          id: window.id,
          label: window.label,
          used: 100 - remainingPercent(window),
          left: remainingPercent(window),
          resetsAt: window.resetsAt ?? null,
          pace: null,
          evenLeft: null,
        })),
        resets: [],
      })),
  );
  return { limits: [...limits, ...quotas], limitNotes: collectLimitNotices(presentations) };
}

export function countedRows(
  machines: ReadonlyArray<EnvironmentUsageStatus>,
  window: UsageSummaryInput,
): Pick<UsageState, "total" | "agents" | "models" | "timeline"> {
  const merged = mergeAnsweredUsage(machines);
  const { costQuality } = merged;
  const known = (cost: number) =>
    costQuality.unpricedShare >= 1 && cost === 0 && merged.records > 0 ? null : cost;
  const hourly = window.resolution === "hour" && window.sinceTime && window.untilTime;
  const slots = hourly
    ? enumerateHourStarts(window.sinceTime, window.untilTime)
    : enumerateDays(window.sinceDay, window.untilDay);
  const found = new Map(
    hourly
      ? merged.hourly.map((hour) => [Date.parse(hour.hourStart), hour] as const)
      : merged.daily.map((day) => [Date.parse(day.day), day] as const),
  );
  return {
    total: {
      tokens: merged.totalTokens,
      cost: known(merged.costUsd),
      input: merged.uncachedInputTokens,
      cached: merged.cachedInputTokens,
      cacheWritten: merged.cacheCreationTokens,
      output: merged.outputTokens,
      thinking: merged.reasoningTokens,
      sessions: merged.sessions,
      partlyUnpriced: costQuality.unpricedShare > 0,
    },
    agents: merged.providers.map(({ provider, totalTokens, costUsd, tokenShare }) => ({
      id: provider,
      name: agentName(provider),
      tokens: totalTokens,
      cost: merged.models
        .filter((model) => model.provider === provider)
        .every((model) => isModelCostUnknown(model))
        ? null
        : costUsd,
      share: tokenShare,
    })),
    models: merged.models.map((model) => ({
      id: `${model.provider}:${model.model}`,
      name: model.model,
      agent: agentName(model.provider),
      tokens: model.totalTokens,
      cost: isModelCostUnknown(model) ? null : model.costUsd,
      share: model.tokenShare,
    })),
    timeline: slots.map((at) => {
      const slot = found.get(Date.parse(at));
      const [spent, costs] = [slot?.totalTokens ?? 0, slot?.costUsd ?? 0];
      const isUnknown = spent > 0 && costs === 0 && costQuality.unpricedShare > 0;
      return { at, tokens: spent, cost: isUnknown ? null : costs };
    }),
  };
}
