/**
 * `@` files, `$` skills and `/` commands above the box. They come a moment after the letters, so one is only taken
 * while the box still says what they were looked up for.
 */
import type { KeyEvent } from "../../term/types.ts";
import type { Suggestion, Suggester } from "../../client/areas/suggest/types.ts";
import type { LineState } from "../../ui/blocks/line.ts";
import { fromText, join, ofPiece } from "../../ui/editor/document.ts";
import { edit, hasSelection } from "../../ui/editor/state.ts";
import {
  clickedRow,
  drawRows,
  movePick,
  PICK_START,
  type PickState,
  restartPick,
  sizedPick,
} from "../../ui/blocks/sheet.ts";
import { bold, quiet, QUIET } from "../../ui/blocks/text.ts";
import type { Dock } from "../types.ts";
import type { Box } from "./box.ts";
import { ownCommands } from "./commands.ts";
import { withReferences } from "./references.ts";

const MOST_ROWS = 8;
const TITLES = {
  "@": "Files, threads, projects and models",
  "#": "Pull requests",
  $: "Skills",
  "/": "Commands and skills",
} as const;
const NOTHING: Readonly<Record<string, string>> = {
  "/": "This agent has no commands or skills.",
  $: "This agent has no skills.",
};
/** Commands about what was said so far. Before the first message there is nothing. */
const LATER: ReadonlySet<string> = new Set(
  ["clear", "compact", "context", "cost", "export", "resume", "rewind", "status", "usage"].map(
    (name) => `/${name}`,
  ),
);
/** Among files these say what they are. */
const OTHERS: ReadonlySet<Suggestion["kind"]> = new Set(["thread", "project", "model"]);
type Sign = keyof typeof TITLES;
const STARTS = /(?:^|\s)[@$/#]/u;
/** The cursor is at the end of a word that asks for something. */
const ASKS = /(?:^|\s)[@$/#]\S*$/u;

/** `@` means a file first of all, if one is called like that. Those that only match somehow come last. */
function filesFirst(items: ReadonlyArray<Suggestion>, query: string): ReadonlyArray<Suggestion> {
  const wanted = query.toLowerCase();
  const rank = ({ id, kind, label }: Suggestion) => {
    if (kind !== "file" && kind !== "folder") return 1;
    const names = [label, id.replace(/^[^:]*:/u, "")].map((name) =>
      name.replace(/\/$/u, "").toLowerCase(),
    );
    // What is typed in full comes first, or Enter would take something in it.
    if (names.includes(wanted)) return -1;
    return label.toLowerCase().includes(wanted) ? 0 : 2;
  };
  return items.toSorted((one, other) => rank(one) - rank(other));
}

export interface Suggesting {
  /** After every change of the text or the cursor. */
  readonly follow: () => void;
  readonly open: () => boolean;
  /** What Enter does with the marked one. */
  readonly enterWords: () => string;
  readonly key: (event: KeyEvent) => boolean;
  readonly dock: () => Dock | null;
  readonly close: () => void;
}

export function createSuggesting(host: {
  /** Any line will do that keeps its text as a document. */
  readonly box: Pick<Box, "line" | "mode" | "rich" | "change">;
  /** There is no thread yet, so what is about one is left out. */
  readonly isNew?: boolean;
  readonly start: () => Suggester;
  /** Enter was pressed and there was nothing to suggest after all. */
  /** The place above the box belongs to a request. */
  readonly isAsked: () => boolean;
  readonly submit: () => void;
  readonly redraw: () => void;
}): Suggesting {
  const { box } = host;
  let suggester: Suggester | null = null;
  let stop = () => {};
  let pick: PickState = PICK_START;
  /** Somebody chose a row with an arrow, so that one is meant and not what was typed. */
  let isChosen = false;
  /** Esc closed the sheet for the word that starts here. */
  let refused: number | null = null;
  /** Enter came before the suggestions for this text. */
  let waiting: { readonly text: string; readonly cursor: number; readonly sends: boolean } | null =
    null;

  const where = () => ({ text: box.line().document.text, cursor: box.line().caret.at });
  const matches = (state: { readonly text: string; readonly cursor: number }) => {
    const now = where();
    return state.text === now.text && state.cursor === now.cursor;
  };
  /** With the commands that T3 answers itself. */
  const suggesterState = () => {
    if (suggester === null) return null;
    const state = suggester.get();
    const isStart =
      state.at !== null &&
      state.text[state.at.start] === "/" &&
      state.text.slice(0, state.at.start).trim() === "";
    if (state.at !== null && state.text[state.at.start] === "@")
      return { ...state, items: filesFirst(state.items, state.at.query) };
    if (!isStart || state.at === null) return state;
    const isNew = host.isNew === true;
    const own = ownCommands(state.at.query, isNew);
    const others = state.items.filter(
      ({ label }) => !own.some((each) => each.label === label) && !(isNew && LATER.has(label)),
    );
    const typed = state.at.query.toLowerCase();
    // What is called like that comes before what only speaks of it.
    const rank = ({ label }: Suggestion) => {
      const name = label.slice(1).toLowerCase();
      return name === typed ? 0 : name.startsWith(typed) ? 1 : 2;
    };
    const items = [...others, ...own].toSorted((one, other) => rank(one) - rank(other));
    return { ...state, items };
  };
  /** The state of the suggestions while the cursor is at a word that asks for some. */
  const asking = () => {
    if (suggester === null || box.mode() !== null || hasSelection(box.line())) return null;
    const state = suggesterState();
    if (state === null || state.at === null || state.at.start === refused) return null;
    const { text, cursor } = where();
    // Older ones may stay on the screen while the next are looked up, but only for the same word.
    return state.at.start < cursor && text[state.at.start] === state.text[state.at.start]
      ? { ...state, at: state.at }
      : null;
  };

  /** What the word at the cursor stands for is still being looked up. The first answer may not even be under way. */
  const isEarly = () => {
    const state = suggesterState();
    if (state === null || box.mode() !== null || hasSelection(box.line())) return false;
    if (matches(state)) return state.at !== null && state.at.start !== refused && state.pending;
    const { text, cursor } = where();
    const word = ASKS.exec(text.slice(0, cursor));
    return word !== null && word.index + word[0].search(/\S/u) !== refused;
  };

  const insertion = (line: LineState, { kind, insert, id, label }: Suggestion) => {
    const rich = box.rich();
    if (rich === null || kind === "command") return fromText(insert);
    if (kind === "thread" || kind === "model" || kind === "pull request")
      return withReferences(insert, fromText);
    const piece =
      kind === "skill"
        ? rich.skillPiece(label.replace(/^\$/u, ""), insert.trimEnd())
        : rich.filePiece(
            // T3 numbers projects, and only their names are for reading.
            kind === "project" ? label : id.replace(/^[^:]*:/u, ""),
            insert.trimEnd(),
          );
    return join(ofPiece(piece), fromText(" "));
  };
  /** A command that is marked and already typed in full: nothing is left to take, so Enter runs it. */
  const isTyped = (state: NonNullable<ReturnType<typeof asking>>) => {
    const marked = state.items[pick.mark ?? 0];
    return (
      marked?.kind === "command" && marked.label === state.text.slice(state.at.start, state.cursor)
    );
  };
  /**
   * The marked one is typed in full and nothing else begins like that, so a sentence can end with it. A folder is only
   * the beginning of what is in it.
   */
  const isNamed = (state: NonNullable<ReturnType<typeof asking>>) => {
    const word = state.text.slice(state.at.start, state.cursor).toLowerCase();
    // The ID of a file is its path, any other says nothing to people.
    const names = ({ id, label, kind }: Suggestion) =>
      [label, ...(kind === "file" || kind === "folder" ? [id.replace(/^[^:]*:/u, "")] : [])].map(
        (name) => name.replace(/^[@$#]/u, "").toLowerCase(),
      );
    const typed = word.slice(1);
    const marked = state.items[pick.mark ?? 0];
    return (
      !isChosen &&
      marked !== undefined &&
      marked.kind !== "command" &&
      marked.kind !== "folder" &&
      names(marked).includes(typed) &&
      state.items.filter((item) => names(item).some((name) => name.startsWith(typed))).length === 1
    );
  };
  const take = (index: number) => {
    const state = asking();
    const item = state?.items[index];
    if (!state || !item || !matches(state)) return;
    const line = box.line();
    const { start, end } = state.at;
    const spaced = line.document.text[end] === " " && item.insert.endsWith(" ");
    box.change(edit(line, { start, end: spaced ? end + 1 : end }, insertion(line, item)));
    follow();
  };

  const arrived = () => {
    const state = suggesterState()!;
    if (waiting !== null && matches(state) && !state.pending) {
      const { sends } = waiting;
      waiting = null;
      const asked = asking();
      const isWhole = asked !== null && isNamed(asked);
      const takes = asked !== null && asked.items.length > 0 && !isTyped(asked);
      if (takes) take(0);
      if (sends && (isWhole || !takes)) host.submit();
    }
    host.redraw();
  };
  function follow() {
    const { text, cursor } = where();
    if (box.mode() !== null) return;
    if (waiting !== null && !matches(waiting)) waiting = null;
    if (suggester === null) {
      if (!STARTS.test(text)) return;
      suggester = host.start();
      stop = suggester.subscribe(arrived);
    }
    const before = suggester.get();
    if (matches(before)) return;
    if (before.text !== text) {
      pick = restartPick(pick);
      isChosen = false;
    }
    suggester.update(text, cursor);
    const now = suggester.get();
    if (now.at === null || (refused !== null && now.at.start !== refused)) refused = null;
    if (now.at === null) pick = PICK_START;
  }

  /** A sign alone asks what there is, so it gets an answer. Later letters may be anything. */
  const nothing = (state: NonNullable<ReturnType<typeof asking>>): Dock | null => {
    const words = NOTHING[state.text[state.at.start]!];
    if (
      host.isAsked() ||
      words === undefined ||
      state.pending ||
      state.at.query !== "" ||
      !matches(state)
    )
      return null;
    return {
      title: [bold(TITLES[state.text[state.at.start] as Sign])],
      height: () => 1,
      draw: (surface) => void surface.text(3, 0, state.problem ?? words, QUIET, surface.width - 4),
    };
  };

  return {
    follow,
    open: () => {
      const state = asking();
      return state !== null && state.items.length > 0;
    },
    enterWords: () => {
      const state = asking();
      if (state === null) return "take";
      return isTyped(state) ? "run it" : isNamed(state) ? "send" : "take";
    },
    key: (event) => {
      // Whatever comes after Enter takes it back.
      waiting = null;
      if (event.ctrl || event.alt || event.shift) return false;
      if ((event.key === "enter" || event.key === "tab") && isEarly()) {
        // Neither the wrong one goes in nor half a word goes out.
        waiting = { ...where(), sends: event.key === "enter" };
        return true;
      }
      const state = asking();
      if (state === null) return false;
      const count = state.items.length;
      switch (event.key) {
        case "escape":
          if (count === 0) return false;
          refused = state.at.start;
          host.redraw();
          return true;
        case "up":
        case "down":
          if (count === 0) return false;
          pick = movePick(pick, count, event.key === "up" ? -1 : 1);
          isChosen = true;
          host.redraw();
          return true;
        case "tab":
        case "enter":
          if (count === 0) return false;
          // Typed in full, a command of ours needs no second Enter.
          if (event.key === "enter" && isTyped(state)) return false;
          if (event.key === "enter" && isNamed(state)) {
            take(pick.mark ?? 0);
            return false;
          }
          take(pick.mark ?? 0);
          return true;
      }
      return false;
    },
    dock: () => {
      const state = asking();
      if (state === null) return null;
      if (state.items.length === 0) return nothing(state);
      const { items } = state;
      const sign = state.text[state.at.start] as Sign;
      return {
        title: [bold(TITLES[sign] ?? "Suggestions")],
        ...(state.problem !== null && { right: [quiet(state.problem)] }),
        height: (_width, most) => {
          pick = sizedPick(pick, items.length, Math.min(most, MOST_ROWS));
          return pick.height;
        },
        draw: (surface) =>
          drawRows(
            surface,
            pick,
            items.map((item) => ({
              key: item.id,
              title: item.label,
              note: item.description,
              ...(OTHERS.has(item.kind) &&
                item.description.toLowerCase() !== item.kind && { right: item.kind }),
            })),
            {
              focused: true,
              empty: "",
              onWheel: (rows) => {
                pick = movePick(pick, items.length, rows);
                host.redraw();
              },
              onClick: (index) => {
                pick = clickedRow(pick, index);
                take(index);
              },
            },
          ),
      };
    },
    close: () => {
      stop();
      suggester?.close();
    },
  };
}
