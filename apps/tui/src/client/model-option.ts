import type { ModelSelection } from "@t3tools/contracts/modelSelection";

/** `selection` with one option changed, ready for `setModel` or `startThread`. */
export function withModelOption(
  selection: ModelSelection,
  id: string,
  value: string | boolean,
): ModelSelection {
  return {
    ...selection,
    options: [...(selection.options ?? []).filter((option) => option.id !== id), { id, value }],
  };
}
