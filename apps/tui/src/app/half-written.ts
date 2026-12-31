/**
 * Whatever somebody has typed is still there after a look at something else, after quitting and after a crash. It is
 * written down while they type (client/drafts.ts), so no way of leaving has to think of it.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { remembered } from "./remembered.ts";
import { formAction } from "../ui/blocks/sheet.ts";
import type { App, AskSheet, PickRow, Sheet } from "./types.ts";

export interface TextStore {
  readonly get: () => string;
  readonly set: (text: string) => void;
}

/** For texts that belong to no machine. */
export const NOWHERE = "-" as EnvironmentId;

/** The text of one line, by a name that says what it is for. Another window that ended may have left it. */
export function halfWritten(app: App, environmentId: EnvironmentId, name: string): TextStore {
  const draft = app.client.lineDraft(environmentId, name);
  draft.takeOver();
  return { get: draft.get, set: draft.set };
}

/**
 * What the lines of a kind say. A thing stays the same object while its text does, and the list while its things do, so a
 * page that shows them makes nothing anew for each letter typed in one of them.
 */
export function halfThings<A>(
  app: App,
  environmentId: EnvironmentId,
  start: string,
  read: (name: string, text: string) => A | null,
) {
  const lines = app.client.lineDrafts(environmentId, start);
  const every = remembered<ReadonlyArray<A>>();
  const others = remembered<ReadonlyArray<A>>();
  let known = new Map<string, { readonly text: string; readonly thing: A | null }>();
  return {
    subscribe: lines.subscribe,
    /** `but`: the one that is typed now. */
    get: (but: string | null = null): ReadonlyArray<A> => {
      const next = new Map(
        lines.get().map(({ name, text }) => {
          const before = known.get(name);
          const thing = before?.text === text ? before.thing : read(name, text);
          return [name, { text, thing }] as const;
        }),
      );
      known = next;
      const things = [...next].flatMap(([name, { thing }]) =>
        name === but || thing === null ? [] : [thing],
      );
      return (but === null ? every : others)(things, () => things);
    },
  };
}

/** What a form was given and is not saved yet. Never a secret: those stay with whoever asked for them. */
export interface HalfForm<A> {
  readonly get: () => A;
  readonly set: (next: Partial<A>) => void;
  /** It is saved, or somebody wants the first values back. */
  readonly clear: () => void;
  /** Something was left here before this form was opened. */
  readonly isAgain: () => boolean;
}

/** Only what differs from `start` is kept, so that the rest follows when the thing itself changes meanwhile. */
export function halfForm<A extends object>(app: App, name: string, start: A): HalfForm<A> {
  const file = `form:${name}`;
  let changed: Partial<A> = {};
  try {
    const read: unknown = JSON.parse(app.kept.read(file) ?? "{}");
    if (typeof read === "object" && read !== null) changed = read as Partial<A>;
  } catch {
    // Cut off or of another version. The form begins as if nothing was left.
  }
  let isAgain = Object.keys(changed).length > 0;
  return {
    get: () => ({ ...start, ...changed }),
    set: (next) => {
      const all = Object.entries({ ...changed, ...next });
      changed = Object.fromEntries(
        all.filter(([key, value]) => value !== start[key as keyof A]),
      ) as Partial<A>;
      const isEmpty = Object.keys(changed).length === 0;
      const problem = app.kept.write(file, isEmpty ? null : JSON.stringify(changed));
      if (problem !== null) app.fail(problem);
    },
    clear: () => {
      changed = {};
      isAgain = false;
      app.kept.write(file, null);
    },
    isAgain: () => isAgain,
  };
}

/** The way back to the first values, while a form shows what was left in it. */
export const startOver = (
  app: App,
  form: Pick<HalfForm<never>, "isAgain" | "clear">,
): ReadonlyArray<PickRow> =>
  form.isAgain()
    ? [
        {
          ...formAction("over", "Start over"),
          note: "you began this before",
          keep: true,
          run: () => {
            form.clear();
            app.redraw();
          },
        },
      ]
    : [];

const wordsOf = ({ title }: Sheet): string =>
  (typeof title === "string" ? title : title.map(({ text }) => text).join("")).trim();

/**
 * Where the text of a question is while somebody writes it: with its owner, or under its title, the form it belongs to
 * and what it is about.
 */
export function storeOf(app: App, sheet: AskSheet, form: Sheet | null): TextStore | null {
  if (sheet.secret || sheet.fleeting) return null;
  if (sheet.draft) return sheet.draft;
  const page = app.page();
  const target = app.target();
  const title = `${form?.kind === "form" ? `${wordsOf(form)}: ` : ""}${wordsOf(sheet)}`;
  const store = halfWritten(
    app,
    target?.ref.environmentId ?? page.thread?.()?.environmentId ?? NOWHERE,
    `ask:${title}:${target?.key ?? page.key}`,
  );
  const usual = sheet.text ?? "";
  return {
    get: store.get,
    // What stands there anyway was not written by anybody.
    set: (text) => store.set(text.trim() === "" || text === usual ? "" : text),
  };
}
