/** The settings as a list: name and value, with one sentence about the marked one in the foot. */
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { drawList } from "../../ui/blocks/list-draw.ts";
import {
  type Arranged,
  arrange,
  type Item,
  LIST_START,
  type ListState,
  markKey,
  move,
  page as turnList,
  reconcile,
  scroll,
} from "../../ui/blocks/list.ts";
import { inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import type { Span } from "../../ui/types.ts";
import { count } from "../format.ts";
import type { App, HintEntry, Moves, Page } from "../types.ts";
import { changeSetting, resetSetting } from "./change.ts";
import { scopesOf } from "./sources.ts";
import type { Scope, Setting } from "./types.ts";

const EMPTY: Arranged = { body: [], pinned: [] };

export interface SettingsPage extends Page {
  readonly setting: () => Setting | null;
  readonly change: () => void;
  readonly reset: () => void;
  /** Whether there is more than one thing they can apply to. */
  readonly canSwitch: () => boolean;
  readonly switchScope: () => void;
  /** Marks one setting of a scope. */
  readonly show: (scope: string, id: string) => void;
}

export function createSettingsPage(
  app: App,
  start: string | null = null,
  first: string | null = null,
): SettingsPage {
  let state: ListState = LIST_START;
  let list: Arranged = EMPTY;
  let height = 10;
  let filter: LineState | null = null;
  let typing = false;
  let key = start;
  /** To mark as soon as it is listed. */
  let wanted = first;
  let stop = () => {};

  const scope = (): Scope => {
    const all = scopesOf(app);
    return all.find((each) => each.key === key) ?? all[0]!;
  };
  const show = (next: string | null) => {
    stop();
    key = next;
    state = LIST_START;
    // What was looked for there may not exist here.
    filter = null;
    typing = false;
    stop = scope().subscribe?.(() => app.redraw("data")) ?? (() => {});
    app.redraw();
  };
  const query = () => (filter ? lineText(filter).trim().toLowerCase() : "");
  const found = (where: Scope) => {
    const words = query().split(/\s+/u).filter(Boolean);
    return where.settings().filter(({ name, group, terms, value }) => {
      const text = [name, group, value, ...(terms ?? [])].join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    });
  };
  const shown = () => found(scope());
  /** Where else what is looked for can be set, when it is not here. */
  const elsewhere = () => {
    if (query() === "" || shown().length > 0) return null;
    for (const where of scopesOf(app)) {
      if (where.named === false || where.key === scope().key) continue;
      const settings = found(where);
      if (settings[0]) return { where, first: settings[0], settings };
    }
    return null;
  };
  const setting = () => shown().find(({ id }) => id === state.mark) ?? null;
  const set = (next: ListState) => {
    state = next;
    wanted = null;
    app.redraw();
  };
  const change = () => {
    const now = setting();
    // The one somebody was led to is not listed yet, and the bar is still on another.
    if (wanted !== null) app.say("The settings are still loading.");
    else if (now) changeSetting(app, now);
  };
  show(start);

  const items = (): ReadonlyArray<Item> => {
    let group = "";
    return shown().flatMap((each): ReadonlyArray<Item> => {
      const heading: ReadonlyArray<Item> =
        each.group === group ? [] : [{ kind: "heading", text: each.group }];
      group = each.group;
      const isOff = each.idle != null || each.locked != null;
      const value: Span = each.changed
        ? { text: each.value, style: { bold: true } }
        : isOff
          ? quiet(each.value)
          : { text: each.value };
      return [
        ...heading,
        {
          kind: "row",
          key: each.id,
          icon: null,
          title: each.name,
          tone: isOff ? "quiet" : "normal",
          columns: [value],
        },
      ];
    });
  };

  const keepFilter = () => {
    typing = false;
    app.redraw();
  };
  const hints = (): ReadonlyArray<HintEntry> => {
    if (typing)
      return [
        { id: "page.enter", label: elsewhere() ? "go there" : "change" },
        { keys: "↑↓", label: "move" },
        { keys: "Tab", label: "keep the filter", run: keepFilter },
        { id: "page.back", label: "clear" },
      ];
    const now = setting();
    return [
      "page.step",
      { id: "page.enter", label: "change" },
      ...(now?.changed ? ["settings.reset"] : []),
      "settings.scope",
      "page.filter",
      "page.back",
    ];
  };

  const moves: Moves = {
    step: (by) => set(move(state, list, height, by)),
    turn: (by) => set(turnList(state, list, height, by)),
    edge: (to) => set(move(state, list, height, to === "start" ? -Infinity : Infinity)),
    enter: () => {
      const other = elsewhere();
      if (other) {
        show(other.where.key);
        wanted = other.first.id;
      } else {
        typing = false;
        change();
      }
      app.redraw();
    },
    copy: () => {
      const now = setting();
      if (now) app.copy(`${now.name}: ${now.value}`, "Setting");
    },
    filter: () => {
      filter ??= createLine();
      typing = true;
      app.redraw();
    },
    find: () => {
      filter ??= createLine();
      typing = true;
      app.redraw();
    },
  };

  return {
    key: "settings",
    title: () => ({ text: "Settings", where: scope().name }),
    places: () => (typing ? ["settings:write", "settings", "write"] : ["settings", "read"]),
    setting,
    change,
    reset: () => {
      const now = setting();
      if (now) resetSetting(app, now);
    },
    canSwitch: () => scopesOf(app).length > 1,
    show: (next, id) => {
      show(next);
      wanted = id;
    },
    switchScope: () => {
      const now = scope().key;
      app.open({
        kind: "pick",
        title: "Settings for",
        placeholder: "This terminal, a machine or a project",
        enter: "show",
        rows: (typed) =>
          scopesOf(app)
            .filter(({ name }) => name.toLowerCase().includes(typed.trim().toLowerCase()))
            .map((each) => ({
              key: each.key,
              title: each.name,
              note: each.note,
              bold: each.key === now,
              run: () => show(each.key),
            })),
      });
    },
    hints,
    status: () => {
      const all = scope().settings();
      const changed = all.filter((each) => each.changed).length;
      return {
        left: changed > 0 ? [quiet(`${changed} changed`)] : [],
        right: [
          quiet(
            query() === "" ? count(all.length, "setting") : `${shown().length} of ${all.length}`,
          ),
        ],
      };
    },
    body: (surface, view) => {
      height = surface.height;
      const problem = scope().problem?.() ?? null;
      list = arrange(problem === null ? items() : []);
      state = reconcile(state, list, height);
      if (wanted !== null) {
        state = markKey(state, list, height, wanted);
        if (state.mark === wanted) wanted = null;
      }
      if (list.body.length === 0) {
        const other = elsewhere();
        const words = other
          ? `This is a setting of ${other.where.name}: ${other.settings
              .slice(0, 3)
              .map(({ name }) => name)
              .join(", ")}. Enter goes there.`
          : (problem ?? "No setting is called that.");
        paragraph(words, surface.width, { style: QUIET }).forEach((line, y) =>
          surface.line(y + 1, line),
        );
        return { above: 0, below: 0 };
      }
      const { above } = drawList(surface, {
        list,
        state,
        columns: [{}],
        focused: view.active,
        callingWords: () => "",
        onClick: (clicked) => {
          app.focusPage();
          const again = state.mark === clicked;
          typing = false;
          state = markKey(state, list, height, clicked);
          // The first click says what it is about, the second one changes it.
          if (again) change();
          app.redraw();
        },
        onWheel: (by) => set(scroll(state, list, height, by)),
      });
      return { above, below: 0 };
    },
    foot: () => {
      const now = setting();
      if (!now) return [];
      const why = now.locked ?? now.idle;
      return [
        ...(why == null ? [] : [inked(`${why}  `, "woke")]),
        ...(now.changed ? [quiet(`Usually ${now.usual}.  `)] : []),
        ...(now.locked == null ? [{ text: now.about }] : []),
      ];
    },
    line: () =>
      typing && filter
        ? {
            state: filter,
            placeholder: "A word of the setting",
            focused: true,
            focus: () => {},
            change: (next) => {
              const before = query();
              filter = next;
              if (query() !== before) state = LIST_START;
            },
          }
        : null,
    marked: () => (setting() ? ["setting"] : []),
    get moves() {
      return { ...moves, ...(typing && { other: keepFilter }) };
    },
    back: () => {
      if (filter === null) return false;
      filter = null;
      typing = false;
      return true;
    },
    close: () => stop(),
  };
}
