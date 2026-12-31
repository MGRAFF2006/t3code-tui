/** Where an event goes: sheet, line, action table, page. This is the only place that handles keys. */
import type { KeyEvent, TerminalEvent } from "../../term/types.ts";
import { updateLine } from "../../ui/blocks/line.ts";
import { nameOf, pressed, shownKey, types } from "../keys.ts";
import type { App } from "../types.ts";
import type { Feedback } from "./feedback.ts";
import { type OpenSheet, sheetEvent, type SheetHost } from "./sheets.ts";
import { actionFor, isKnown } from "./table.ts";
import { offersUndo } from "./undo.ts";
import type { Opened } from "./opened.ts";
import { isLetter, waits, type Words } from "./words.ts";

export interface RouteHost extends SheetHost {
  readonly app: App;
  readonly feedback: Feedback;
  readonly words: Words;
  readonly opened: Opened;
  readonly sheet: () => OpenSheet | null;
  /** Text marked with the mouse outside of the line. */
  readonly takeSelection: () => string | null;
}

function runKey(host: RouteHost, name: string, global: boolean): boolean {
  const { app } = host;
  const page = app.page();
  const found = actionFor(
    app,
    global ? app.table.all.filter((action) => action.where === undefined) : app.table.all,
    name,
    page.places(),
    page.line?.()?.focused === true,
  );
  if (!found) return false;
  // Trying a machine again is no other place, and what is typed for it has to stay.
  if (global && found.action.id !== "app.goOn") app.closeSheets();
  if (found.possible === true) found.action.run(app, name);
  else app.refuse(found.action, found.possible);
  return true;
}

/** Settles what the last notice left open. True when the key belonged to it. */
function answersNotice({ feedback }: RouteHost, name: string): boolean {
  const notice = feedback.notice();
  if (!notice) return false;
  const isTaken = notice.run !== null && name === (notice.kind === "armed" ? notice.key : "ctrl+r");
  // What was said stays until its time is over, or else until this key.
  if (notice.kind === "said" && !notice.stays && !isTaken) return false;
  feedback.clear(isTaken);
  if (notice.run === null || !isTaken) return false;
  // The second press only does what the first one announced, or nothing.
  if (notice.still()) notice.run();
  return true;
}

/** `Settled. ^Z undoes` stands on the screen. */
const canTakeBack = ({ app, feedback }: RouteHost): boolean => {
  const notice = feedback.notice();
  return notice?.kind === "said" && offersUndo(notice.text) && app.undo.possible();
};

/** A Ctrl key is pressed on purpose, so one that does nothing here says what it is for. */
function tellWhereElse(app: App, name: string): void {
  if (!name.startsWith("ctrl+")) return;
  const use = app.table.all.find(
    (action) => action.help !== undefined && app.table.keysOf(action).includes(name),
  )?.help;
  const words = typeof use === "function" ? use(app) : use;
  if (words) app.say(`${shownKey(name)} does nothing here. Elsewhere: ${words}.`);
}

function key(host: RouteHost, event: KeyEvent): void {
  const { app } = host;
  const name = nameOf(event);
  if (host.sheet() === null && host.words.take(event)) return;
  if (host.opened.holds(name)) return;
  if (answersNotice(host, name)) return;
  if (name === "ctrl+c") {
    const marked = host.takeSelection();
    if (marked !== null) {
      host.copy(marked);
      return;
    }
  }
  const sheet = host.sheet();
  if (sheet) {
    if (!sheetEvent(sheet, event, host) && name !== "ctrl+z") runKey(host, name, true);
    return;
  }
  // As long as a result offers it, that is what is taken back. It goes with the first letter that is typed.
  if (name === "ctrl+z" && canTakeBack(host)) {
    app.undo.run();
    return;
  }
  const page = app.page();
  if (types(event) && page.line?.()?.focused === true && canTakeBack(host)) host.feedback.clear();
  if (page.before?.(event)) return;
  const line = page.line?.();
  // Alt with an arrow goes from word to word, End to the end of the text. Without words both go on to the page.
  const hasNoWords =
    line?.state.document.text === "" &&
    (name === "alt+left" || name === "alt+right" || name === "end" || name === "ctrl+end");
  if (line?.focused && !hasNoWords) {
    const step = updateLine(line.state, event);
    if (step.handled) {
      if (step.copy !== null) host.copy(step.copy);
      line.change(step.state);
      return;
    }
    // With a cursor only text is undone, so that nobody brings back a thread while they mean a word.
    if (name === "ctrl+z") {
      app.say("There is no change in the text to undo.");
      return;
    }
  }
  // Where a key is asked for, and in a line, no letter is a command.
  const isCommand = line?.focused !== true && page.wantsKey?.() !== true;
  const leads = isCommand && actionFor(app, app.table.all, name, page.places(), false);
  if (leads && waits(event, leads.action)) {
    const run = () => void host.opened.by(() => runKey(host, name, false));
    host.words.hold(event, run, leads.action.asksAtOnce);
    return;
  }
  const run = () => runKey(host, name, false);
  const isDone =
    (isCommand && isLetter(event) ? host.opened.by(run) : run()) || page.event?.(event) === true;
  if (!isDone) tellWhereElse(app, name);
  if (!isCommand) return;
  if (isDone) host.words.acted(event);
  else if (isLetter(event)) {
    // Whoever goes over rows quickly meets one it is not for, and goes on.
    if (isKnown(app, name, page.places())) host.words.hold(event, () => {});
    else host.words.begin(event);
  }
}

/**
 * Enter pressed while the program was starting arrives as Ctrl+J, because the terminal still had the shell's settings.
 * Without a cursor Ctrl+J means nothing else.
 */
function asEnter(host: RouteHost, event: KeyEvent): KeyEvent {
  if (nameOf(event) !== "ctrl+j") return event;
  const sheet = host.sheet();
  const { line, shell } = host.app.page();
  const typing = sheet ? sheet.line !== null : line?.()?.focused === true || shell?.typing();
  return typing ? event : { ...event, key: "enter", ctrl: false };
}

export function route(host: RouteHost, event: TerminalEvent): void {
  const { shell } = host.app.page();
  if (shell?.typing() === true && host.sheet() === null) {
    if (event.type === "key") {
      if (host.feedback.notice()?.kind !== "said") host.feedback.clear();
      // Marked text is copied as everywhere. The next key takes the mark away, so that Ctrl+C is the shell's again.
      const text = host.takeSelection();
      if (text !== null && nameOf(event) === "ctrl+c") {
        host.copy(text);
        return;
      }
    }
    if (shell.send(event)) return;
  }
  if (event.type === "key") {
    const isAsked = host.sheet() === null && host.app.page().wantsKey?.() === true;
    for (const each of isAsked ? [event] : pressed(event)) {
      // What is typed into a box goes on in the thread that opens from it.
      const isCommand = host.sheet() === null && host.app.page().line?.()?.focused !== true;
      key(host, asEnter(host, each));
      host.words.passed(each, isCommand);
    }
    return;
  }
  if (event.type !== "paste") return;
  const sheet = host.sheet();
  if (sheet) {
    sheetEvent(sheet, event, host);
    return;
  }
  const page = host.app.page();
  if (page.line?.()?.focused === true && canTakeBack(host)) host.feedback.clear();
  if (page.before?.(event)) return;
  const line = page.line?.();
  if (!line?.focused) {
    page.event?.(event);
    return;
  }
  const step = updateLine(line.state, event);
  if (step.handled) line.change(step.state);
}
