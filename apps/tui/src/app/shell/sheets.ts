/** The sheets that are open: at most two, the upper one has the keys. */
import { asAnswer } from "../../origin.ts";
import type { TerminalEvent } from "../../term/types.ts";
import type { Hint } from "../../ui/blocks/bars.ts";
import {
  createLine,
  type LineState,
  type LineStep,
  lineText,
  replaced,
  reveal,
  updateLine,
} from "../../ui/blocks/line.ts";
import {
  answerRow,
  CHOOSE_START,
  clickedRow,
  dangerLast,
  followPick,
  PICK_START,
  type PickState,
  restartPick,
  type SheetRow,
  stepPick,
} from "../../ui/blocks/sheet.ts";
import { types } from "../keys.ts";
import type { TextStore } from "../half-written.ts";
import type { AskSheet, ChooseSheet, PickRow, PickSheet, Sheet } from "../types.ts";

export interface OpenSheet {
  readonly sheet: Sheet;
  /** Of a question, the safe one first. */
  readonly answers: ChooseSheet["answers"];
  pick: PickState;
  /** Only sheets that ask for text have a line. */
  line: LineState | null;
  /** What is typed, on the disk while it is typed. null: it must not be, or there is no line. */
  readonly draft: TextStore | null;
  /** The line began with what somebody had typed before and not used. */
  readonly isAgain: boolean;
  /** Why the text cannot be used, until the next key. */
  problem: string | null;
  /** What was typed is on its way. The line takes nothing meanwhile, but Esc leaves. */
  waits: boolean;
  /** When it was last looked at the rows were still those for the words before. */
  loose: boolean;
  /** Enter came before the rows for this text. Until then the keys behind it wait too. */
  enterFor: { readonly text: string; readonly until: number; readonly run: () => void } | null;
}

const PAGE = 8;

/** The answer that changes nothing stands first, so that the first arrow key marks it. */
const safeFirst = ({ answers }: ChooseSheet) =>
  answers.toSorted((a, b) => Number(b.key === "n") - Number(a.key === "n"));

/** Where the text of an answer was begun before, it goes on, and ^Z brings back what would stand there. */
function lineOf(sheet: PickSheet | AskSheet, begun: string | null): LineState {
  const text = sheet.text ?? "";
  const line = createLine({
    text,
    multiline: sheet.kind === "ask" && sheet.multiline === true,
    secret: sheet.kind === "ask" && sheet.secret === true,
  });
  return begun === null ? line : replaced(line, begun);
}

export function openSheet(sheet: Sheet, draft: TextStore | null = null): OpenSheet {
  const before = draft?.get() ?? "";
  const begun =
    sheet.kind === "ask" && before !== "" && before !== (sheet.text ?? "") ? before : null;
  return {
    sheet,
    answers: sheet.kind === "choose" ? safeFirst(sheet) : [],
    pick:
      sheet.kind === "choose"
        ? CHOOSE_START
        : sheet.kind === "pick" && sheet.start !== undefined
          ? { ...PICK_START, key: sheet.start }
          : PICK_START,
    line: hasLine(sheet) ? lineOf(sheet, begun) : null,
    draft: sheet.kind === "ask" ? draft : null,
    isAgain: begun !== null && !(sheet.kind === "ask" && sheet.draft !== undefined),
    problem: null,
    waits: false,
    loose: false,
    enterFor: null,
  };
}

const hasLine = (sheet: Sheet): sheet is PickSheet | AskSheet =>
  sheet.kind === "pick" || sheet.kind === "ask";

export function rowsOf(open: OpenSheet): ReadonlyArray<SheetRow> {
  const { sheet } = open;
  if (sheet.kind === "choose")
    return open.answers.map(({ key, label, note }) => answerRow(key, label, note));
  if (sheet.kind === "pick") return dangerLast(sheet.rows(open.line ? lineText(open.line) : ""));
  return sheet.kind === "form" ? dangerLast(sheet.rows()) : [];
}

const textOf = ({ line }: OpenSheet) => (line === null ? "" : lineText(line).trim());

/** The rows as they are now, with the mark still on its own. */
export function markedRows(open: OpenSheet): ReadonlyArray<SheetRow> {
  const rows = rowsOf(open);
  open.loose = open.sheet.kind === "pick" && open.sheet.waits?.(textOf(open)) === true;
  // Who types asks for the best of what fits, also when that arrives later. Moving the bar chooses another row.
  if (
    open.sheet.kind === "pick" &&
    (open.sheet.best || textOf(open) !== "") &&
    open.pick.moved !== true
  )
    open.pick = { ...open.pick, key: undefined, top: 0 };
  if (open.sheet.kind === "form" && open.sheet.start && open.pick.moved !== true) {
    const key = open.sheet.start();
    const mark = rows.findIndex((row) => row.key === key);
    if (mark >= 0) open.pick = { ...open.pick, mark, key };
  }
  if (open.sheet.kind === "pick" || open.sheet.kind === "form")
    open.pick = followPick(
      open.pick,
      rows,
      open.line !== null && lineText(open.line).trim() !== "",
    );
  return rows;
}

export interface SheetHost {
  /** Takes the sheet away, then runs what was chosen. */
  readonly finish: (open: OpenSheet, run: () => void) => void;
  readonly cancel: (open: OpenSheet) => void;
  readonly fail: (reason: string) => void;
  /** The upper one, which has the keys. */
  readonly sheet: () => OpenSheet | null;
  /** Whether it was not left meanwhile. */
  readonly isOpen: (open: OpenSheet) => boolean;
  readonly redraw: () => void;
  /** Until when what is typed behind an Enter that waits is kept back. */
  readonly patience: () => number;
  readonly copy: (text: string) => void;
}

export function takeLineStep(open: OpenSheet, step: LineStep, host: SheetHost): void {
  if (open.waits) return;
  const before = open.line && lineText(open.line);
  open.line = step.state;
  if (before !== lineText(step.state)) open.draft?.set(lineText(step.state));
  if (step.copy !== null) host.copy(step.copy);
  if (before !== lineText(step.state)) open.pick = restartPick(open.pick);
}

const placeOf = (rows: ReadonlyArray<SheetRow>, key: SheetRow["key"]): number | null => {
  const at = rows.findIndex((row) => row.key === key);
  return at < 0 ? null : at;
};

const canRun = (row: SheetRow): row is PickRow => row.gap !== true;

function choose(open: OpenSheet, index: number, host: SheetHost): void {
  const { sheet } = open;
  if (sheet.kind === "choose") {
    const answer = open.answers[index];
    if (answer) host.finish(open, answer.run);
    return;
  }
  const row = rowsOf(open)[index];
  if (!row || !canRun(row)) return;
  if (row.disabled != null) host.fail(row.disabled);
  else if (row.keep || sheet.kind === "form") row.run();
  else host.finish(open, row.run);
}

export function clickRow(open: OpenSheet, index: number, host: SheetHost): void {
  open.pick = { ...clickedRow(open.pick, index), key: rowsOf(open)[index]?.key };
  choose(open, index, host);
}

export const wheelRows = (open: OpenSheet, by: number) => {
  open.pick = stepPick(open.pick, markedRows(open), by);
};

function submit(open: OpenSheet, host: SheetHost): void {
  const { sheet, line } = open;
  if (sheet.kind !== "ask") {
    // Of rows for the words before nobody meant one.
    const meant = open.loose ? undefined : open.pick.key;
    const rows = markedRows(open);
    const text = textOf(open);
    // What stands there is still for the words before. The first row for these is what they mean.
    if (sheet.kind === "pick" && text !== "" && !open.pick.moved && sheet.waits?.(text)) {
      open.enterFor = {
        text,
        until: host.patience(),
        run: asAnswer(() => submit(open, host)),
      };
      return;
    }
    const { mark, key } = open.pick;
    // More can have come since the last frame, and another row has the mark now. They mean the one they saw, or none
    // when that is gone.
    const seen = meant === undefined || meant === key ? mark : placeOf(rows, meant);
    if (seen !== null) choose(open, seen, host);
    else if (mark === null && sheet.kind === "choose" && sheet.enter !== undefined) {
      const usual = open.answers.findIndex((answer) => answer.key === sheet.enter);
      if (usual >= 0) choose(open, usual, host);
    }
    return;
  }
  if (open.waits) return;
  const settle = (problem: string | null) => {
    // Used, also when they have left meanwhile. An owner knows himself when his text is done with.
    if (problem === null && sheet.draft === undefined) open.draft?.set("");
    if (!host.isOpen(open)) {
      // Whoever left still has to hear that it did not work.
      if (problem !== null) host.fail(problem);
    } else if (problem === null) host.finish(open, () => {});
    else {
      open.problem = problem;
      host.redraw();
    }
  };
  const answer = sheet.run(line ? lineText(line) : "");
  if (!(answer instanceof Promise)) {
    settle(answer);
    return;
  }
  open.waits = true;
  void answer
    .finally(() => {
      open.waits = false;
    })
    .then(settle);
}

/** Enter waited for the rows of this text, and they are there. Called before each frame. */
export function enterIfDue(open: OpenSheet): void {
  const { sheet, enterFor } = open;
  if (enterFor === null || sheet.kind !== "pick") return;
  if (enterFor.text !== textOf(open)) open.enterFor = null;
  else {
    markedRows(open);
    if (sheet.waits?.(enterFor.text)) return;
    open.enterFor = null;
    // Nobody has seen these rows, but the first one is what was asked for.
    open.pick = { ...open.pick, key: undefined };
    queueMicrotask(enterFor.run);
  }
}

const MOVES: Readonly<Record<string, number>> = { up: -1, down: 1, pageup: -PAGE, pagedown: PAGE };
/** More rows than any form has. Elsewhere these keys belong to the text, or there are few rows. */
const EDGES: Readonly<Record<string, number>> = { home: -1_000, end: 1_000 };

/** Words for a row of a form that takes some begin its line. False: the row takes none. */
function writeOn(open: OpenSheet, event: TerminalEvent, host: SheetHost): boolean {
  const row = markedRows(open)[open.pick.mark ?? -1] as PickRow | undefined;
  if (!row?.writes || row.disabled != null) return false;
  row.run();
  const next = host.sheet();
  return next !== null && next !== open && next.sheet.kind === "ask"
    ? sheetEvent(next, event, host)
    : false;
}

/** Returns false for what the sheet has no use for. */
export function sheetEvent(open: OpenSheet, event: TerminalEvent, host: SheetHost): boolean {
  const { sheet, line } = open;
  if (event.type === "key" || event.type === "paste") open.enterFor = null;
  if (event.type === "paste" && open.waits) return true;
  if (event.type === "key") {
    open.problem = null;
    if (open.waits && event.key !== "escape") return true;
    const move = MOVES[event.key] ?? (sheet.kind === "form" ? EDGES[event.key] : undefined);
    const plain = !event.ctrl && !event.alt;
    if (event.key === "escape") {
      host.cancel(open);
      return true;
    }
    if (move !== undefined && plain && !event.shift && sheet.kind !== "ask") {
      if (sheet.kind === "text")
        open.pick = { ...open.pick, top: Math.max(0, open.pick.top + move) };
      else open.pick = stepPick(open.pick, markedRows(open), move);
      return true;
    }
    if (event.key === "enter" && plain && !event.shift) {
      submit(open, host);
      return true;
    }
    const pressed = event.shift ? "Shift+Tab" : "Tab";
    const tab = sheet.hints?.find(({ keys }) => keys === pressed);
    if (event.key === "tab" && plain && tab?.run) {
      tab.run();
      return true;
    }
    if (event.key === "tab" && plain && sheet.kind === "pick" && sheet.several) {
      const row = markedRows(open)[open.pick.mark ?? -1];
      if (!row || !canRun(row)) return true;
      if (row.disabled != null) host.fail(row.disabled);
      else {
        row.run();
        open.line = createLine();
        // On the row that is chosen now, so that Enter leaves it at that.
        open.pick = { ...PICK_START, key: row.key, moved: true };
      }
      return true;
    }
    if (event.key === "tab" && plain && line?.options.secret) {
      open.line = reveal(line);
      return true;
    }
    if (line === null && event.key === "/") return false;
    if (sheet.kind === "form" && types(event) && event.key !== "space") {
      // On other rows letters mean nothing, and must not reach the page below.
      writeOn(open, event, host);
      return true;
    }
    if (sheet.kind === "text" && plain) {
      sheet.keys?.find(({ key }) => key === event.key)?.run();
      return true;
    }
    if (sheet.kind === "choose" && plain) {
      const index = open.answers.findIndex((answer) => answer.key === event.key);
      if (index >= 0) choose(open, index, host);
      return true;
    }
  }
  if (sheet.kind === "form" && event.type === "paste") {
    if (!writeOn(open, event, host))
      host.fail("Nothing was pasted: this row takes no text. ↑↓ go to one that does.");
    return true;
  }
  if (line !== null && (event.type === "key" || event.type === "paste")) {
    const step = updateLine(line, event);
    if (step.handled) {
      takeLineStep(open, step, host);
      return true;
    }
  }
  // Letters mean nothing to a sheet without a cursor, and must not reach the page below it.
  return event.type === "paste" || (event.type === "key" && !event.ctrl);
}

export function sheetHints(open: OpenSheet, host: SheetHost): ReadonlyArray<Hint> {
  const { sheet } = open;
  const enter = (label: string): Hint => ({
    keys: "Enter",
    label,
    run: () => submit(open, host),
  });
  const rows = markedRows(open);
  const marked = open.pick.mark === null ? undefined : rows[open.pick.mark];
  const own = (marked as PickRow | undefined)?.enter;
  const out: Hint = { keys: "Esc", label: "back", out: true, run: () => host.cancel(open) };
  const move: Hint = { keys: "↑↓", label: "move" };
  if (sheet.kind === "pick")
    return [
      enter(own ?? sheet.enter ?? "choose"),
      ...(sheet.several ? [{ keys: "Tab", label: "and go on" }] : []),
      move,
      ...(sheet.hints ?? []),
      out,
    ];
  if (sheet.kind === "ask")
    return [
      enter(sheet.enter),
      ...(sheet.multiline ? [{ keys: "^J", label: "new line" }] : []),
      ...(open.line?.options.secret
        ? [
            {
              keys: "Tab",
              label: open.line.options.revealed ? "hide" : "show",
              run: () => {
                if (open.line) open.line = reveal(open.line);
              },
            },
          ]
        : []),
      ...(sheet.hints ?? []),
      out,
    ];
  if (sheet.kind === "form") {
    const usual = marked?.acts ? "do it" : "change";
    return [enter(own ?? usual), move, ...(sheet.hints ?? []), out];
  }
  if (sheet.kind === "text")
    return [
      ...(sheet.keys ?? []).map(({ key, label, run }) => ({ keys: key, label, run })),
      out,
      ...(sheet.hints ?? []),
    ];
  if (sheet.instead) return sheet.instead;
  return [
    { keys: open.answers.map(({ key }) => key).join(" "), label: sheet.verb ?? "choose" },
    ...(sheet.hints ?? []),
    out,
  ];
}
