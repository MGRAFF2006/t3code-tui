/** One message to several models. Each gets a thread, and a worktree of its own so that they do not meet. */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ModelChoice } from "../../client/types.ts";
import { padded } from "../../ui/blocks/text.ts";
import { SYMBOLS } from "../../ui/icons.ts";
import { fullName, sameModel } from "../options/groups.ts";
import type { App } from "../types.ts";

export function pickModels(
  app: App,
  input: {
    readonly models: () => ReadonlyArray<ModelChoice>;
    readonly chosen: () => ReadonlyArray<ModelSelection>;
    readonly set: (models: ReadonlyArray<ModelSelection>) => void;
  },
): void {
  const { models, chosen, set } = input;
  const names = 24;
  app.open({
    kind: "pick",
    title: "Send to several models",
    placeholder: "Type to filter",
    enter: "take it or not",
    empty: "No model matches.",
    rows: (query) => {
      const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
      return models()
        .filter((choice) =>
          words.every((word) =>
            `${choice.providerLabel} ${choice.label}`.toLowerCase().includes(word),
          ),
        )
        .map((choice) => {
          const on = chosen().some((each) => sameModel(each, choice.selection));
          return {
            key: `${choice.selection.instanceId}:${choice.selection.model}`,
            before: [{ text: on ? `${SYMBOLS.done} ` : "  ", style: { bold: true } }],
            title: padded(fullName(choice), names),
            bold: on,
            disabled: choice.unavailable,
            keep: true,
            run: () =>
              set(
                on
                  ? chosen().filter((each) => !sameModel(each, choice.selection))
                  : [...chosen(), choice.selection],
              ),
          };
        });
    },
  });
}
