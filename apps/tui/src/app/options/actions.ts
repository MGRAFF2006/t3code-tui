/** Ctrl+O: one flat list of everything that can be chosen here, filtered by typing. */
import { SYMBOLS } from "../../ui/icons.ts";
import { padded, QUIET } from "../../ui/blocks/text.ts";
import type { Action, App, OptionSource, PickRow } from "../types.ts";

const NAMES = 18;

/** How well a value fits: its name begins so, a word in it does, it is in there, or only its group is meant. */
function rankOf(label: string, words: ReadonlyArray<string>): number {
  const text = label.toLowerCase();
  return Math.max(
    0,
    ...words.map((word) =>
      text.startsWith(word) ? 0 : text.includes(` ${word}`) ? 1 : text.includes(word) ? 2 : 3,
    ),
  );
}

function rowsOf(source: OptionSource, query: string): ReadonlyArray<PickRow> {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  const found = source.groups().flatMap((group) =>
    group.values
      .filter(({ label, terms }) => {
        const text = `${group.name} ${label} ${terms ?? ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .map((value) => ({ group: group.name, value, rank: rankOf(value.label, words) }))
      // What cannot be chosen comes last, in its group or, once something is typed, of all.
      .toSorted((a, b) => Number(a.value.disabled != null) - Number(b.value.disabled != null)),
  );
  const ordered =
    words.length === 0
      ? found
      : found.toSorted(
          (a, b) =>
            Number(a.value.disabled != null) - Number(b.value.disabled != null) || a.rank - b.rank,
        );
  return ordered.map(({ group, value }, index): PickRow => ({
    key: value.key,
    before: [
      { text: padded(group === ordered[index - 1]?.group ? "" : group, NAMES), style: QUIET },
      { text: value.on ? `${SYMBOLS.done} ` : "  ", style: { bold: true } },
    ],
    title: value.label,
    bold: value.on,
    note: value.note,
    disabled: value.disabled ?? null,
    run: value.set,
  }));
}

/** Settings that only some models have, by the words people look for them with. */
const SOME_HAVE: ReadonlyArray<readonly [words: RegExp, name: string]> = [
  [/^(?:eff|reas|think)/iu, "effort"],
  [/^fast/iu, "fast mode"],
  [/^(?:plan|mode|build)/iu, "plan mode"],
];

function missing(source: OptionSource, query: string): string | null {
  const name = SOME_HAVE.find(([words]) => words.test(query.trim()))?.[1];
  return name ? `${source.subject ?? "This model"} has no ${name} setting.` : null;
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
    emptyFor: (query) => missing(source, query),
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
