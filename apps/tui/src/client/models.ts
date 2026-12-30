/** Models a person can pick, with their options and, when one cannot run, why. Pure. */
import "./i18n.ts";
import { getProviderSummary } from "@t3tools/client-runtime/provider-status";
import {
  isProviderSnapshotPickerReady,
  resolveProviderInstanceDisplayName,
} from "@t3tools/client-runtime/state/provider-instance-display";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { isManagedDriverAllowed } from "@t3tools/contracts/managedPolicy";
import { isProviderDriverKind } from "@t3tools/contracts/providerInstance";
import {
  isProviderAvailable,
  type ServerConfig,
  type ServerProvider,
} from "@t3tools/contracts/server";
import { resolveReportedProviderEnabled } from "@t3tools/contracts/settings";
import {
  formatModelSlugName,
  getProviderOptionCurrentValue,
  getProviderOptionDescriptors,
  selectableProviderOptionChoices,
} from "@t3tools/shared/model";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import type { ModelChoice } from "./types.ts";

const ALL_RUNTIME_MODES: ReadonlyArray<RuntimeMode> = [
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access",
];

type ProjectDefaults = Parameters<typeof resolveProjectSettings>[2];

function usable(provider: ServerProvider): boolean {
  return (
    provider.enabled &&
    provider.installed &&
    provider.auth.status !== "unauthenticated" &&
    isProviderAvailable(provider) &&
    isProviderSnapshotPickerReady(provider)
  );
}

function providerProblem(
  config: ServerConfig,
  projectId: ProjectId | null,
  provider: ServerProvider,
  label: string,
): string | null {
  if (
    isProviderDriverKind(provider.driver) &&
    !isManagedDriverAllowed(config.managedPolicy, provider.driver)
  )
    return `${label} is turned off by this machine's policy.`;
  if (!resolveReportedProviderEnabled(config.settings, projectId, provider))
    return `${label} is turned off. Turn it on in T3 Code's settings.`;
  if (usable({ ...provider, enabled: true })) return null;
  const { headline, detail } = getProviderSummary({ ...provider, enabled: true });
  return `${label}: ${detail ?? headline}`.replace(/([^.!?])$/u, "$1.");
}

/** The model a new thread gets when the person picks none, by the server's settings. */
export function defaultModel(
  config: ServerConfig,
  projectId: ProjectId | null,
  project:
    | (ProjectDefaults & { readonly defaultModelSelection?: ModelSelection | null })
    | undefined,
  now: number,
): ModelSelection | null {
  const settings = resolveProjectSettings(config.settings, projectId, project).settings;
  const configured = settings.defaultModelSelection ?? project?.defaultModelSelection ?? null;
  const chosen = resolveNewThreadModelSelection({
    defaultSelection: configured,
    fallbackSelection: settings.fallbackModelSelection ?? null,
    providers: config.providers,
    settings: config.settings,
    projectId,
    now,
  }).selection;
  if (chosen) return chosen;
  for (const provider of config.providers) {
    const model = provider.models.find((entry) => entry.isDefault) ?? provider.models[0];
    if (model && providerProblem(config, projectId, provider, "") === null)
      return { instanceId: provider.instanceId, model: model.slug };
  }
  return null;
}

export function modelChoices(input: {
  readonly config: ServerConfig;
  readonly projectId: ProjectId | null;
  /** The thread's model: always listed, and its options carry the thread's values. */
  readonly current: ModelSelection | null;
  readonly fallback: ModelSelection | null;
}): ReadonlyArray<ModelChoice> {
  const { config, projectId, current, fallback } = input;
  return config.providers.flatMap((provider) => {
    const providerLabel = resolveProviderInstanceDisplayName(provider);
    const problem = providerProblem(config, projectId, provider, providerLabel);
    const preferences = config.settings.providerModelPreferences?.[provider.instanceId];
    const hidden = new Set(preferences?.hiddenModels ?? []);
    const order = new Map((preferences?.modelOrder ?? []).map((slug, index) => [slug, index]));
    const isCurrent = (model: ServerProvider["models"][number]) =>
      current?.instanceId === provider.instanceId &&
      (model.slug === current.model || model.aliases?.includes(current.model) === true);
    return provider.models
      .filter((model) => model.isCustom || !hidden.has(model.slug) || isCurrent(model))
      .toSorted((a, b) => (order.get(a.slug) ?? Infinity) - (order.get(b.slug) ?? Infinity) || 0)
      .map((model): ModelChoice => {
        const own = isCurrent(model) ? current : null;
        const selection = own ?? { instanceId: provider.instanceId, model: model.slug };
        const usual = new Map(
          (model.capabilities
            ? getProviderOptionDescriptors({ caps: model.capabilities })
            : []
          ).map((descriptor) => [descriptor.id, getProviderOptionCurrentValue(descriptor) ?? null]),
        );
        const backend = provider.subProviders?.find((entry) => entry.name === model.subProvider);
        return {
          selection,
          label: model.name,
          providerLabel,
          unavailable: problem ?? backend?.unavailableReason ?? null,
          isDefault: fallback?.instanceId === provider.instanceId && fallback.model === model.slug,
          runtimeModes: provider.supportedRuntimeModes ?? ALL_RUNTIME_MODES,
          planMode: provider.showInteractionModeToggle !== false,
          options: model.capabilities
            ? getProviderOptionDescriptors({
                caps: model.capabilities,
                selections: selection.options,
              }).map((descriptor) => ({
                id: descriptor.id,
                label: descriptor.label,
                value: getProviderOptionCurrentValue(descriptor, selection) ?? null,
                usual: usual.get(descriptor.id) ?? null,
                choices:
                  descriptor.type === "boolean"
                    ? [
                        { value: true, label: "On" },
                        { value: false, label: "Off" },
                      ]
                    : selectableProviderOptionChoices(descriptor).map((choice) => ({
                        value: choice.id,
                        label: choice.label,
                      })),
              }))
            : [],
        };
      });
  });
}

export const hasModel = (
  providers: ReadonlyArray<ServerProvider>,
  { instanceId, model }: ModelSelection,
): boolean => {
  const provider = providers.find((each) => each.instanceId === instanceId);
  // One that has not looked yet lists none, and that says nothing.
  return (
    provider !== undefined &&
    (provider.models.length === 0 ||
      provider.models.some((each) => each.slug === model || each.aliases?.includes(model) === true))
  );
};

export function modelLabel(
  providers: ReadonlyArray<ServerProvider>,
  selection: ModelSelection,
): string {
  const model = providers
    .find((provider) => provider.instanceId === selection.instanceId)
    ?.models.find(
      (entry) => entry.slug === selection.model || entry.aliases?.includes(selection.model),
    );
  return model?.name ?? formatModelSlugName(selection.model);
}
