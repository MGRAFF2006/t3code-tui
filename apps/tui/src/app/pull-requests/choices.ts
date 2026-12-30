/** Labels, reviewers, people and reactions: rows with a tick that Enter turns on and off. */
import type { Failure, Result } from "../../client/types.ts";
import type { Choice, Reaction } from "../../client/areas/pulls/types.ts";
import { icon } from "../../ui/icons.ts";
import { matching } from "../matching.ts";
import type { App } from "../types.ts";
import { REACTIONS } from "./parts.ts";

const SEARCH_MS = 300;

export interface ChoiceOptions {
  readonly title: string;
  readonly placeholder: string;
  /** Nothing has what was typed. */
  readonly empty: string;
  /** There is nothing to choose from at all. */
  readonly none: string;
  readonly load: (
    query?: string,
  ) => Promise<{ readonly ok: true; readonly choices: ReadonlyArray<Choice> } | Failure>;
  /** The forge has more than it lists at first. */
  readonly searches?: boolean;
  /** All that are on after the change, for trackers that want the whole list. */
  readonly set: (choice: Choice, on: boolean, all: ReadonlyArray<Choice>) => Promise<Result>;
}

export async function pickChoices(app: App, options: ChoiceOptions): Promise<void> {
  const isHere = app.here();
  const first = await app.busy("Reading the choices", options.load());
  if (!first.ok) {
    app.fail(first.message, () => void pickChoices(app, options));
    return;
  }
  if (!isHere("You went on before the choices came, so nothing was changed.")) return;
  let choices = first.choices;
  let asked = "";
  let later: (() => void) | null = null;
  let problem: string | null = null;
  const changing = new Set<string>();
  const start = new Set(choices.filter(({ on }) => on).map(({ id }) => id));
  const search = (query: string) => {
    if (options.searches !== true || query === asked) return;
    asked = query;
    later?.();
    later = app.clock.later(SEARCH_MS, () => {
      void options.load(query).then((found) => {
        if (asked !== query) return;
        problem = found.ok ? null : found.message;
        if (found.ok) {
          const known = new Set(choices.map(({ id }) => id));
          choices = [...choices, ...found.choices.filter(({ id }) => !known.has(id))];
        }
        app.redraw("data");
      });
    });
  };
  const turn = async (choice: Choice) => {
    if (changing.has(choice.id)) return;
    changing.add(choice.id);
    const on = !choice.on;
    const put = (value: boolean) => {
      choices = choices.map((each) => (each.id === choice.id ? { ...each, on: value } : each));
      app.redraw();
    };
    put(on);
    const done = await app.act(() =>
      options.set(
        choice,
        on,
        choices.filter((each) => each.on),
      ),
    );
    if (!done) put(!on);
    changing.delete(choice.id);
  };
  app.open({
    kind: "pick",
    title: options.title,
    placeholder: options.placeholder,
    empty: options.empty,
    emptyFor: (query) => problem ?? (query.trim() === "" ? options.none : null),
    enter: "on, off",
    closed: () => later?.(),
    rows: (query) => {
      const words = query.trim();
      search(words);
      return matching(choices, words, ({ label, detail }) => [label, detail ?? ""])
        .toSorted((a, b) => Number(start.has(b.id)) - Number(start.has(a.id)))
        .map((choice) => ({
          key: choice.id,
          title: choice.label,
          icon: choice.on ? icon("done") : undefined,
          note: choice.detail === choice.label ? undefined : (choice.detail ?? undefined),
          keep: true,
          run: () => void turn(choice),
        }));
    },
  });
}

export function pickReaction(
  app: App,
  reactions: () => ReadonlyArray<Reaction>,
  react: (content: Reaction["content"], on: boolean) => Promise<Result>,
): void {
  app.open({
    kind: "pick",
    title: "React",
    placeholder: "Type to filter",
    enter: "react",
    rows: (query) =>
      matching(REACTIONS, query.trim(), ({ name }) => [name]).map(({ content, sign, name }) => {
        const now = reactions().find((each) => each.content === content);
        const mine = now?.mine === true;
        return {
          key: content,
          icon: mine ? icon("done") : undefined,
          before: [{ text: `${sign}  ` }],
          title: name,
          right: mine ? "yours, Enter takes it back" : now?.count ? String(now.count) : undefined,
          run: () => void app.act(() => react(content, !mine)),
        };
      }),
  });
}
