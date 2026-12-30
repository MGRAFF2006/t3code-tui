/** How a setting of this terminal is read, changed and taken back. */
import { SYMBOLS } from "../../ui/icons.ts";
import { DEFAULTS, type Settings } from "../settings.ts";
import type { App } from "../types.ts";
import type { Setting } from "./types.ts";

type Key = keyof Settings;
type Value<K extends Key> = readonly [value: Settings[K], label: string, note?: string];
type Words = Pick<Setting, "group" | "name" | "about"> & Partial<Pick<Setting, "terms" | "idle">>;

export const BACK = "^Z undoes";
export function put(app: App, next: Partial<Settings>): void {
  const now = app.settings();
  const before = Object.fromEntries(
    Object.keys(next).map((key) => [key, now[key as Key]]),
  ) as Partial<Settings>;
  app.change(next);
  app.undo.push(async () => {
    app.change(before);
    return { ok: true };
  });
}

export function one<K extends Key>(
  app: App,
  key: K,
  values: ReadonlyArray<Value<K>>,
  words: Words,
): Setting {
  // null stands for "not asked yet", which is the first value.
  const usual = DEFAULTS[key] ?? values[0]![0];
  const now = app.settings()[key] ?? usual;
  const set = (value: Settings[K]) => put(app, { [key]: value } as Partial<Settings>);
  const labelOf = (value: Settings[K]) =>
    values.find(([each]) => each === value)?.[1] ?? String(value);
  const other = values.find(([value]) => value !== now);
  return {
    id: key,
    ...words,
    value: labelOf(now),
    usual: labelOf(usual),
    changed: now !== usual,
    change:
      values.length === 2 && other
        ? { kind: "flip", to: other[1], set: () => set(other[0]) }
        : {
            kind: "choose",
            choices: () =>
              values.map(([value, label, note]) => ({
                label,
                ...(note !== undefined && { note }),
                on: value === now,
                same: value === app.settings()[key],
                set: () => set(value),
              })),
          },
    reset: () => set(usual),
    back: BACK,
  };
}

const LONGEST = 20;
/** Any number of these at once. The sheet stays open, so that several can be ticked in a row. */
export function ticks<K extends "listColumns" | "hiddenTags" | "askBefore">(
  app: App,
  key: K,
  values: () => ReadonlyArray<readonly [value: Settings[K][number], label: string]>,
  words: Words & { readonly none: string },
): Setting {
  const { none, ...rest } = words;
  type Each = Settings[K][number];
  const now = (): ReadonlyArray<Each> => app.settings()[key];
  // All of their names would leave no room for the name of the setting beside them.
  const said = (some: ReadonlyArray<Each>) => {
    if (some.length === 0) return none;
    const names = values().flatMap(([value, label]) => (some.includes(value) ? [label] : []));
    const all = names.join(", ");
    return all.length <= LONGEST ? all : `${names.length} of ${values().length}`;
  };
  const isUsual = (some: ReadonlyArray<Each>) =>
    some.length === usual.length && usual.every((each) => some.includes(each));
  const usual: ReadonlyArray<Each> = DEFAULTS[key];
  const set = (some: ReadonlyArray<Each>) =>
    put(app, {
      [key]: values()
        .map(([value]) => value)
        .filter((value) => some.includes(value)),
    } as Partial<Settings>);
  return {
    id: key,
    ...rest,
    value: said(now()),
    usual: said(usual),
    changed: !isUsual(now()),
    change: {
      kind: "open",
      run: () =>
        app.open({
          kind: "pick",
          title: rest.name,
          placeholder: "Type to filter",
          enter: "tick",
          empty: none,
          rows: (query) =>
            values()
              .filter(([, label]) => label.toLowerCase().includes(query.trim().toLowerCase()))
              .map(([value, label]) => ({
                key: label,
                title: `${now().includes(value) ? SYMBOLS.done : " "} ${label}`,
                keep: true,
                run: () =>
                  set(
                    now().includes(value)
                      ? now().filter((each) => each !== value)
                      : [...now(), value],
                  ),
              })),
        }),
    },
    reset: () => set(usual),
    back: BACK,
  };
}
