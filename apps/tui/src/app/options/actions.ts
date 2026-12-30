/** Ctrl+O: one flat list of everything that can be chosen here, filtered by typing. */
import { SYMBOLS } from "../../ui/icons.ts";
import { padded, QUIET } from "../../ui/blocks/text.ts";
import type { ThreadRow } from "../../client/types.ts";
import { threadOptions } from "../conversation/facts.ts";
import { named } from "../format.ts";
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
  const page = app.page();
  const opened = page.options?.();
  if (opened) showOptions(app, opened.title, () => page.options?.() ?? opened, first);
}

/** `now` is asked for each frame, because another model has other settings. */
function showOptions(
  app: App,
  title: string,
  now: () => OptionSource | null,
  first?: string,
  closed?: () => void,
): void {
  const source = (): OptionSource | null => {
    const own = now();
    return own === null || first === undefined
      ? own
      : {
          ...own,
          groups: () =>
            own.groups().toSorted((a, b) => Number(b.name === first) - Number(a.name === first)),
        };
  };
  app.open({
    kind: "pick",
    title,
    placeholder: now()?.placeholder ?? "Type to filter: sonnet, low, supervised, plan",
    enter: "choose",
    several: true,
    rows: (query) => {
      const own = source();
      return own === null ? [] : rowsOf(own, query);
    },
    emptyFor: (query) => {
      const own = source();
      return own === null ? "Loading" : missing(own, query);
    },
    ...(closed && { closed }),
  });
}

/** Those of a thread that is only marked. */
function openOptionsOf(app: App, { ref, title }: ThreadRow): void {
  const handle = app.client.open(ref);
  const stops = [handle, handle.models].map((each) => each.subscribe(() => app.redraw("data")));
  let working = 0;
  let isOpen = true;
  const finish = () => {
    if (isOpen || working > 0) return;
    for (const stop of stops) stop();
    handle.close();
  };
  const act: App["act"] = (...given) => {
    working += 1;
    return app.act(...given).finally(() => {
      working -= 1;
      finish();
    });
  };
  showOptions(
    app,
    `Options of “${named(title)}”`,
    () => threadOptions(app, handle, ref, act),
    undefined,
    () => {
      isOpen = false;
      // What was chosen begins right after the sheet is gone.
      queueMicrotask(finish);
    },
  );
}
const inList = (app: App) => app.page().places().includes("list");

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
    when: (app) =>
      app.page().options?.() != null ||
      (inList(app) && app.target() !== null) ||
      "Open a thread first, or start a new one.",
    run: (app) => {
      const row = app.target();
      if (inList(app) && row) openOptionsOf(app, row);
      else openOptions(app);
    },
  },
  {
    // What `/model` runs. Ctrl+K has the row above for it.
    id: "option.model",
    when: (app) => app.page().options?.() != null,
    run: (app) => openOptions(app, "Model"),
  },
];
