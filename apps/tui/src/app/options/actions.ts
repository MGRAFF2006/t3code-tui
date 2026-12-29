/** Ctrl+O: one flat list of everything that can be chosen here, filtered by typing. */
import { SYMBOLS } from "../../ui/icons.ts";
import { padded, QUIET } from "../../ui/blocks/text.ts";
import type { Action, App, OptionSource, PickRow } from "../types.ts";

const NAMES = 18;

function rowsOf(source: OptionSource, query: string): ReadonlyArray<PickRow> {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  return source.groups().flatMap((group) =>
    group.values
      .filter(({ label, terms }) => {
        const text = `${group.name} ${label} ${terms ?? ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .map((value, index): PickRow => ({
        key: value.key,
        before: [
          { text: padded(index === 0 ? group.name : "", NAMES), style: QUIET },
          { text: value.on ? `${SYMBOLS.done} ` : "  ", style: { bold: true } },
        ],
        title: value.label,
        bold: value.on,
        note: value.note,
        disabled: value.disabled ?? null,
        run: value.set,
      })),
  );
}

function openOptions(app: App) {
  const source = app.page().options?.();
  if (!source) return;
  app.open({
    kind: "pick",
    title: source.title,
    placeholder: source.placeholder,
    enter: "choose",
    rows: (query) => rowsOf(source, query),
  });
}

export const optionActions: ReadonlyArray<Action> = [
  {
    id: "app.options",
    name: "Model, effort, permissions and mode",
    terms: ["options", "reasoning"],
    keys: ["ctrl+o"],
    hint: "options",
    help: "model and options",
    when: (app) => app.page().options?.() != null || "Open a thread first, or start a new one.",
    run: openOptions,
  },
];
