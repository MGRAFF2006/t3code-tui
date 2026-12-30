/** The settings as a list: name and value, with one sentence about the marked one in the foot. */
import { lineAgain, type LineState, lineText } from "../../ui/blocks/line.ts";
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
import { icon } from "../../ui/icons.ts";
import { shorten } from "../../ui/text/cells.ts";
import type { Span } from "../../ui/types.ts";
import { count } from "../format.ts";
import { DECIDED_GROUP } from "./decided.ts";
import type { App, HintEntry, Moves, Page } from "../types.ts";
import { changeSetting, resetSetting } from "./change.ts";
import { scopesOf } from "./sources.ts";
import type { Owner, Scope, Setting } from "./types.ts";

const FOLD = "fold:";
const GENERAL: Omit<Owner, "scopes" | "gone"> = {
  key: "settings",
  other: "for what",
  title: "Settings for",
  placeholder: "This terminal, a machine or a project",
};
/** The column is as wide as its longest value, and the names need their room. All of it stands in the line of Enter. */
const VALUE = 36;
const isChanged = ({ changed, away }: Setting) => changed && away === undefined;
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
  owner?: Owner,
): SettingsPage {
  const about = owner ?? GENERAL;
  const scopes = owner?.scopes ?? (() => scopesOf(app));
  const opened = new Set<string>();
  let state: ListState = LIST_START;
  let list: Arranged = EMPTY;
  let height = 10;
  let filter: LineState | null = null;
  let typing = false;
  /** The words of the filter are new. */
  let isAsked = false;
  let key = start;
  /** To mark as soon as it is listed. */
  let wanted = first;
  let stop = () => {};

  const scope = (): Scope => {
    const all = scopes();
    const found = all.find((each) => each.key === key);
    // An agent that was removed must not turn into the next one.
    if (found === undefined && owner && key !== null)
      return { key, name: "", settings: () => [], problem: () => owner.gone };
    return found ?? all[0]!;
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
    for (const where of scopes()) {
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
    else if (state.mark?.startsWith(FOLD)) {
      if (!opened.delete(state.mark)) opened.add(state.mark);
      app.redraw();
    }
  };
  show(start);

  const isOpen = ({ group }: Setting) => query() !== "" || opened.has(`${FOLD}${group}`);
  const items = (): ReadonlyArray<Item> => {
    let group = "";
    const all = shown();
    const headingOf = (each: Setting): ReadonlyArray<Item> => {
      if (each.group === group) return [];
      if (each.acts === true) return [];
      // While somebody looks for one, its part is only a heading: Enter should mean what was found.
      if (each.folded !== true || query() !== "") return [{ kind: "heading", text: each.group }];
      const changed = all.filter((one) => one.group === each.group && isChanged(one)).length;
      const label = `${each.group}${changed === 0 ? "" : `, ${changed} changed`}`;
      return [{ kind: "fold", key: `${FOLD}${each.group}`, label, open: isOpen(each) }];
    };
    return all.flatMap((each): ReadonlyArray<Item> => {
      const heading = headingOf(each);
      group = each.group;
      if (each.folded === true && !isOpen(each)) return heading;
      const isOff = each.idle != null || each.locked != null || each.dim === true;
      const words = shorten(each.value, VALUE);
      const value: Span = isChanged(each)
        ? { text: words, style: { bold: true } }
        : isOff
          ? quiet(words)
          : { text: words };
      return [
        ...heading,
        {
          kind: "row",
          key: each.id,
          icon: each.used === true ? icon("done") : null,
          title: each.name,
          tone: isOff ? "quiet" : "normal",
          ...(each.acts === true && { apart: true }),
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
        { keys: "Tab", label: "keep the filter", run: keepFilter },
        { keys: "↑↓", label: "move" },
        { id: "page.back", label: "clear" },
      ];
    const now = setting();
    return [
      "page.step",
      ...(now?.group === DECIDED_GROUP
        ? []
        : [
            {
              id: "page.enter",
              label: now
                ? (now.enter ?? (now.acts === true ? "do it" : "change"))
                : "open or close",
            },
          ]),
      ...(now?.changed
        ? [now.away === undefined ? "settings.reset" : { id: "settings.reset", label: now.away }]
        : []),
      { id: "settings.scope", label: about.other },
      ...(now?.test ? ["settings.test"] : []),
      "page.filter",
      "page.back",
    ];
  };

  const look = () => {
    filter = lineAgain(filter);
    typing = true;
    app.redraw();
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
    filter: look,
    find: look,
  };

  return {
    key: about.key,
    title: () => scope().title?.() ?? { text: "Settings", where: scope().name, always: true },
    places: () => (typing ? ["settings:write", "settings", "write"] : ["settings", "read"]),
    setting,
    change,
    reset: () => {
      const now = setting();
      if (now) resetSetting(app, now);
    },
    canSwitch: () => scopes().length > 1,
    show: (next, id) => {
      show(next);
      wanted = id;
    },
    switchScope: () => {
      const now = scope().key;
      app.open({
        kind: "pick",
        title: about.title,
        placeholder: about.placeholder,
        enter: "show",
        rows: (typed) =>
          scopes()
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
      const changed = all.filter(isChanged).length;
      return {
        left: changed > 0 ? [quiet(`${changed} changed`)] : [],
        right: [
          quiet(
            query() === ""
              ? (scope().counted?.() ?? count(all.length, "setting"))
              : `${shown().length} of ${all.length}`,
          ),
        ],
      };
    },
    body: (surface, view) => {
      height = surface.height;
      const problem = scope().problem?.() ?? null;
      list = arrange(problem === null ? items() : []);
      state = reconcile(state, list, height);
      // Other words find a setting too, but Enter should mean the one that is called that.
      if (isAsked && list.body.length > 0) {
        const words = query().split(/\s+/u);
        const best = shown().find(({ name }) =>
          words.every((word) => name.toLowerCase().includes(word)),
        );
        if (best) state = markKey(state, list, height, best.id);
        isAsked = false;
      }
      if (wanted !== null) {
        const folded = shown().find(({ id, folded }) => id === wanted && folded === true);
        if (folded && !isOpen(folded)) {
          opened.add(`${FOLD}${folded.group}`);
          list = arrange(items());
        }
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
          const wasMarked = view.active && state.mark === clicked;
          app.focusPage();
          typing = false;
          state = markKey(state, list, height, clicked);
          const how = setting()?.change;
          // Then the first click says what it is about, and the second one changes it.
          const isAtOnce = how?.kind === "flip" || (how?.kind === "open" && how.atOnce === true);
          if (wasMarked || !isAtOnce) change();
          app.redraw();
        },
        onWheel: (by) => set(scroll(state, list, height, by)),
      });
      return { above, below: 0 };
    },
    foot: () => {
      const now = setting();
      if (!now)
        return state.mark?.startsWith(FOLD) ? [quiet("Enter opens or closes this part")] : [];
      const why = now.locked ?? now.idle;
      return [
        ...(why == null ? [] : [inked(`${why}  `, "woke")]),
        ...(isChanged(now) ? [quiet(`Usually ${now.usual}.  `)] : []),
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
              if (query() !== before) {
                state = LIST_START;
                isAsked = true;
              }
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
