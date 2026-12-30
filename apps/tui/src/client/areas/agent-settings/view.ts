/** The settings of an agent as fields. Pure. */
import type { ProviderInstanceDescription } from "@t3tools/client-runtime/provider-instance-settings";
import { usageAccessReadsSentence } from "@t3tools/client-runtime/state/usage-access";
import { savedProviderText } from "@t3tools/client-runtime/provider-instance-draft";
import { providerSecretSettings } from "@t3tools/client-runtime/provider-secret-forms";
import {
  configuredCommandArgs,
  readProviderConfigBoolean,
  readSelectValue,
} from "@t3tools/client-runtime/provider-settings-form";
import type { SecretSettingDraft } from "@t3tools/client-runtime/secret-request";
import { SecretProviderId } from "@t3tools/contracts/secretReference";
import { isSecretReference } from "@t3tools/contracts/settingsSecretValue";
import type { AgentField, AgentVariable, KeptSecret, NewSecret } from "./types.ts";

export const keptOf = (saved: unknown, stored: boolean): KeptSecret =>
  isSecretReference(saved)
    ? { kind: "reference", source: saved.provider, reference: saved.reference }
    : { kind: stored ? "stored" : "none" };

export const draftOf = (secret: NewSecret): SecretSettingDraft =>
  "value" in secret
    ? { sourceId: null, text: secret.value }
    : { sourceId: SecretProviderId.make(secret.source), text: secret.reference };

/** Until somebody chose, Usage asks for it. */
export const USAGE = "usageAccess";

export function fieldsOf(is: ProviderInstanceDescription): ReadonlyArray<AgentField> {
  const { instance, configFields, locks, definition, row } = is;
  const secrets = new Map(
    providerSecretSettings(is).map((setting): [string, AgentField] => [
      setting.id,
      {
        id: setting.id,
        label: setting.label,
        explanation: setting.description ?? null,
        example: setting.placeholder ?? null,
        kind: {
          type: "secret",
          now: keptOf(setting.saved, setting.stored),
          takesReference: setting.acceptsReference,
        },
        locked: setting.managedReason ?? null,
      },
    ]),
  );
  const fields = configFields.flatMap((field): ReadonlyArray<AgentField> => {
    const id = `config.${field.key}` as const;
    const secret = secrets.get(id);
    if (secret) {
      secrets.delete(id);
      return [secret];
    }
    const text = savedProviderText(instance, id);
    return [
      {
        id,
        label: field.label,
        explanation: field.description ?? null,
        example: field.placeholder ?? null,
        kind:
          field.control === "switch"
            ? {
                type: "switch",
                value: readProviderConfigBoolean(
                  instance.config,
                  field.key,
                  field.defaultBooleanValue ?? false,
                ),
              }
            : field.control === "select"
              ? {
                  type: "choice",
                  value: readSelectValue(instance.config, field.key, field.options),
                  choices: (field.options ?? []).map(({ value, label }) => ({ value, label })),
                }
              : { type: "text", value: text },
        ...(field.control === "switch" && { usual: field.defaultBooleanValue ?? false }),
        ...(field.control === "select" && {
          usual: readSelectValue(undefined, field.key, field.options),
        }),
        locked: locks?.configKeys.has(field.key) ? locks.reason : null,
      },
    ];
  });
  const reads = usageAccessReadsSentence(row.driver);
  return [
    {
      id: "displayName",
      label: "Name",
      explanation: null,
      // Of one from the registry only its own name helps, and that is what it has until somebody changes it.
      example: row.driver === "acpRegistry" ? null : (definition?.label ?? row.driver),
      kind: { type: "text", value: instance.displayName ?? "" },
      locked: null,
    },
    ...(reads === null
      ? []
      : [
          {
            id: USAGE,
            label: "Show in Usage",
            explanation: reads,
            example: null,
            kind: { type: "switch", value: instance.usageAccess === "allowed" },
            usual: false,
            locked: null,
          } as const,
        ]),
    // The key instead of a sign-in stands in front, as on T3's page.
    ...secrets.values(),
    ...fields,
  ];
}

export const argumentsOf = ({ hasCommandArguments, instance }: ProviderInstanceDescription) =>
  hasCommandArguments ? configuredCommandArgs(instance.config) : null;

export const variablesOf = ({
  environment,
}: ProviderInstanceDescription): ReadonlyArray<AgentVariable> =>
  environment.map(({ name, sensitive, value, valueRedacted }) => ({
    name,
    secret: sensitive,
    value: sensitive || typeof value !== "string" ? "" : value,
    now: keptOf(
      value,
      valueRedacted === true || (sensitive && typeof value === "string" && value !== ""),
    ),
  }));
