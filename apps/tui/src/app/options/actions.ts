/** Ctrl+O: one flat list of everything that can be chosen here, filtered by typing. */
import { SYMBOLS } from "../../ui/icons.ts";
import { padded, QUIET } from "../../ui/blocks/text.ts";
import type { Action, App, OptionSource, PickRow } from "../types.ts";

const NAMES = 18;
const MODE = "Mode";
const MODE_WORDS = /^(?:mode|plan|build)/iu;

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
        const text = `${group.name} ${group.terms ?? ""} ${label} ${terms ?? ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .map((value) => ({
        group: group.name,
        value,
        // These words name the mode, however many models have the same letters in their names.
        rank:
          group.name === MODE && MODE_WORDS.test(words[0] ?? "")
            ? Math.min(...words.map((word) => rankOf(value.label, [word]))) - 10
            : rankOf(value.label, words),
      }))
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
const SOME_HAVE: ReadonlyArray<readonly [words: RegExp, name: string, group: RegExp]> = [
  [/^(?:eff|reas|think)/iu, "effort", /effort|reasoning|thinking/iu],
  [/^fast/iu, "fast mode", /fast/iu],
  [MODE_WORDS, "plan mode", /^mode$/iu],
];

function missing(source: OptionSource, query: string): string | null {
  const [, name, group] = SOME_HAVE.find(([words]) => words.test(query.trim())) ?? [];
  // It has the setting, and only the rest of the words fits none of its values.
  if (group && source.groups().some((each) => group.test(each.name))) return null;
  if (name) return `${source.subject ?? "This model"} has no ${name} setting.`;
  // An agent that is not signed in may have no models yet, so its name finds nothing.
  return source.groups().some((each) => each.name === "Model")
    ? "Nothing matches. ^K “Providers” shows which agents are off or not signed in."
    : null;
}

/** `first` is the name of the group that stands before the others. */
function openOptions(app: App, first?: string) {
  const own = app.page().options?.();
  if (!own) return;
  const source: OptionSource =
    first === undefined
      ? own
      : {
          ...own,
          groups: () =>
            own.groups().toSorted((a, b) => Number(b.name === first) - Number(a.name === first)),
        };
  app.open({
    kind: "pick",
    title: source.title,
    placeholder: source.placeholder,
    enter: "choose",
    rows: (query) => rowsOf(source, query),
    emptyFor: (query) => missing(source, query),
  });
}

/** The mode of the page as a switch. null where there is none to choose. */
const modeOf = (app: App) => {
  const values = app
    .page()
    .options?.()
    ?.groups()
    .find(({ name }) => name === MODE)?.values;
  const plan = values?.find(({ key }) => key === "mode:plan");
  const build = values?.find(({ key }) => key === "mode:default");
  return plan && build ? { isPlan: plan.on, other: plan.on ? build : plan } : null;
};

export const optionActions: ReadonlyArray<Action> = [
  {
    id: "option.plan",
    name: (app) => (modeOf(app)?.isPlan ? "Plan mode off" : "Plan mode on"),
    terms: ["build", "mode", "propose"],
    when: (app) => modeOf(app) !== null,
    run: (app) => {
      const mode = modeOf(app);
      if (!mode) return;
      mode.other.set();
      app.say(
        mode.isPlan
          ? "Plan mode is off. The agent changes files again."
          : "Plan mode is on. The agent only plans until you say go.",
      );
    },
  },
  {
    id: "app.options",
    name: "Model, effort, permissions and mode",
    terms: ["options", "reasoning"],
    keys: ["ctrl+o"],
    hint: "options",
    help: "model and options",
    when: (app) => app.page().options?.() != null || "Open a thread first, or start a new one.",
    run: (app) => openOptions(app),
  },
  {
    // What `/model` runs. Ctrl+K has the row above for it.
    id: "option.model",
    when: (app) => app.page().options?.() != null,
    run: (app) => openOptions(app, "Model"),
  },
];
