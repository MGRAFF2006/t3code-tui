/** Model, its options, permissions and mode as groups of choices, for a thread and for a new one. */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInteractionMode, RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { withModelOption } from "../../client/model-option.ts";
import type { ModelChoice } from "../../client/types.ts";
import type { OptionGroup } from "../types.ts";

export const PERMISSIONS: Readonly<Record<RuntimeMode, string>> = {
  "approval-required": "Supervised",
  "auto-accept-edits": "Auto-accept edits",
  auto: "Auto",
  "full-access": "Full access",
};

export const PERMISSION_NOTES: Readonly<Record<RuntimeMode, string>> = {
  "approval-required": "asks before commands and file changes",
  "auto-accept-edits": "edits freely, asks before other actions",
  auto: "the provider approves routine actions",
  "full-access": "runs commands without asking",
};

export const sameModel = (one: ModelSelection | null, other: ModelSelection | null) =>
  one?.instanceId === other?.instanceId && one?.model === other?.model;

export const choiceFor = (
  models: ReadonlyArray<ModelChoice>,
  selection: ModelSelection | null,
): ModelChoice | null =>
  models.find((choice) => sameModel(choice.selection, selection)) ??
  (selection === null ? (models.find((choice) => choice.isDefault) ?? null) : null);

/** `Claude Opus 5.5`, unless the model's name says whose it is. */
export const fullName = ({ label, providerLabel }: ModelChoice) =>
  label.toLowerCase().includes(providerLabel.toLowerCase()) || /^gpt/iu.test(label)
    ? label
    : `${providerLabel} ${label}`;

type Values = ModelChoice["options"][number];

/** What an option is set to for this selection, else what the model starts with. */
export const optionValue = (selection: ModelSelection | null, option: Values) =>
  selection?.options?.find(({ id }) => id === option.id)?.value ?? option.value;

const isEffort = ({ id }: Values) => /effort|reasoning|thinking/iu.test(id);
/** The agents have names of their own for it, and people look for any of them. */
const EFFORT_WORDS = "effort reasoning thinking";
const nameOf = ({ id, label }: Values) =>
  label.trim() ||
  id.replace(/([a-z])([A-Z])/gu, "$1 $2").replace(/^./u, (first) => first.toUpperCase());

/**
 * What was chosen, in words: `Low`, `Fast mode`, `Speed: Flex`. What is as usual says nothing, except the effort where
 * `always` asks for it.
 */
export function optionWords(
  choice: ModelChoice,
  selection: ModelSelection | null,
  always = false,
): string {
  return choice.options
    .flatMap((option) => {
      const value = optionValue(selection, option);
      const isUsual = option.usual !== undefined && value === option.usual;
      if (isUsual && !(always && isEffort(option))) return [];
      if (typeof value === "boolean") return value ? [nameOf(option)] : [`${nameOf(option)}: Off`];
      const label = option.choices.find((each) => each.value === value)?.label;
      if (label === undefined) return [];
      return isEffort(option) ? [label] : [`${nameOf(option)}: ${label}`];
    })
    .join(", ");
}

export function modelGroups(input: {
  readonly models: ReadonlyArray<ModelChoice>;
  readonly selection: ModelSelection | null;
  readonly setModel: (selection: ModelSelection) => void;
}): ReadonlyArray<OptionGroup> {
  const { models, selection, setModel } = input;
  const current = choiceFor(models, selection);
  return [
    {
      name: "Model",
      values: models.map((choice) => ({
        key: `${choice.selection.instanceId}:${choice.selection.model}`,
        label: fullName(choice),
        terms: choice.providerLabel,
        on: choice === current,
        disabled: choice.unavailable,
        set: () => setModel(choice.selection),
      })),
    },
    ...(current?.options ?? []).map((option) => {
      const value = optionValue(selection, option);
      return {
        // T3 has a mode of its own, which stands beside it with the same two choices.
        name: nameOf(option) === "Mode" ? "Agent’s mode" : nameOf(option),
        ...(isEffort(option) && { terms: EFFORT_WORDS }),
        values: option.choices.map((each) => ({
          key: `${option.id}:${each.value}`,
          label: each.label,
          on: each.value === value,
          set: () =>
            setModel(withModelOption(selection ?? current!.selection, option.id, each.value)),
        })),
      };
    }),
  ];
}

export function permissionGroup(
  choice: ModelChoice | null,
  current: RuntimeMode | null,
  set: (mode: RuntimeMode) => void,
): OptionGroup {
  return {
    name: "Permissions",
    values: (choice?.runtimeModes ?? (current === null ? [] : [current])).map((mode) => ({
      key: `permissions:${mode}`,
      label: PERMISSIONS[mode],
      on: mode === current,
      set: () => set(mode),
    })),
  };
}

export function modeGroup(
  choice: ModelChoice | null,
  current: ProviderInteractionMode,
  set: (mode: ProviderInteractionMode) => void,
): ReadonlyArray<OptionGroup> {
  if (choice && !choice.planMode) return [];
  return [
    {
      name: "Mode",
      values: [
        {
          key: "mode:default",
          label: "Build",
          terms: "plan off",
          on: current === "default",
          set: () => set("default"),
        },
        {
          key: "mode:plan",
          label: "Plan",
          terms: "plan on",
          on: current === "plan",
          set: () => set("plan"),
        },
      ],
    },
  ];
}
