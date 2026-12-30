/**
 * A shell of the thread. While its cursor is there every key but Ctrl+T goes to it. Then the letters are commands, and
 * the shell goes on.
 */
import type { ProjectAction } from "../../client/areas/terminals/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { TerminalEvent } from "../../term/types.ts";
import { bold, inked, quiet, QUIET } from "../../ui/blocks/text.ts";
import { measure } from "../../ui/text/cells.ts";
import type { Surface } from "../../ui/types.ts";
import { browse } from "../browse.ts";
import { count } from "../format.ts";
import { nameOf } from "../keys.ts";
import { leadsOut } from "../keys/rules.ts";
import { partOf, terminalPiece, textOf, withContexts } from "../conversation/contexts.ts";
import { fromText, isEmpty, join, ofPiece } from "../../ui/editor/document.ts";
import { placeName, placeOf } from "../place-name.ts";
import { toBox } from "../to-box.ts";
import type { App, HintEntry, Page, PageView } from "../types.ts";
import { createFind } from "./find.ts";
import { lastCommand, withoutEmpty } from "./last-command.ts";
import { askToEnd } from "./end.ts";
import { noteEnd, noteTyping, remember, terminalsOf } from "./known.ts";
import { type Mark, moveTo, rangeOf, scrollBy, topRow } from "./reading.ts";
import { openShell, type Shell } from "./shell.ts";
import type { Rows } from "../../ui/emulator/commands.ts";

const WHEEL_ROWS = 3;
const LOADING_AFTER_MS = 300;
const HANDS_REST_MS = 800;
/** What a program gets for a real Ctrl+T, which is ours otherwise. */
const CTRL_T = "\x14";
const LINK = /https?:\/\/[^\s"'<>`|)\]}]+/u;

export interface TerminalPage extends Page {
  readonly thread: () => ThreadRef;
  readonly id: () => string;
  readonly isTyping: () => boolean;
  readonly type: () => void;
  readonly read: () => void;
  /** Shows another shell of the thread, or a new one. */
  readonly show: (id: string, action?: ProjectAction) => void;
  readonly sendCtrlT: () => void;
  readonly extend: (by: 1 | -1) => void;
  /** Somebody chose rows. The bar alone only stands where the shell was left. */
  readonly hasMarked: () => boolean;
  /** Puts the marked rows into the message of the thread, or the last command with its output, and leads there. */
  readonly quote: () => void;
  readonly clear: () => void;
  readonly end: () => void;
  /** The address in the marked rows. */
  readonly link: () => string | null;
  readonly browse: () => void;
  readonly copyAll: () => void;
}

export function createTerminalPage(
  app: App,
  ref: ThreadRef,
  start: { readonly id: string; readonly action?: ProjectAction },
): TerminalPage {
  let { id, action } = start;
  /** Made with the first frame, because only then its size is known. */
  let shell: Shell | null = null;
  let asked = app.clock.now();
  let typing = true;
  let lastKey = { at: -Infinity, enter: false };
  /** What to say when the page goes, while it still waits for the hands. */
  let ending: string | null = null;
  /** Typed before the screen of the shell was there. Only then it is known how a key is written for it. */
  let early: ReadonlyArray<TerminalEvent> = [];
  let mark: Mark = { row: 0, from: null };
  let isChosen = false;
  let columns = 80;
  let rows = 24;

  const emulator = () => shell?.emulator() ?? null;
  const height = () => emulator()?.lines().length ?? rows;
  const set = (next: Mark) => {
    mark = next;
    app.redraw();
  };
  const choose = (next: Mark) => {
    isChosen = true;
    set(next);
  };
  const find = createFind(
    () => shell,
    (row) => {
      const screen = emulator();
      isChosen = true;
      if (screen) mark = moveTo(screen, height(), { row, from: null }, row);
    },
  );

  const mine = () => terminalsOf(app, ref);
  /** The list knows what runs in it. A shell that is just starting only knows its own name. */
  const label = () =>
    mine().find((row) => row.id === id)?.label ?? shell?.terminal.get().label ?? "Terminal";
  const row = () => mine().find((each) => each.id === id) ?? null;

  const drop = () => {
    ending = null;
    shell?.close();
    shell = null;
    early = [];
    find.leave();
  };
  const show = (next: string, run?: ProjectAction) => {
    drop();
    id = next;
    action = run;
    asked = app.clock.now();
    mark = { row: 0, from: null };
    isChosen = false;
    remember(app, ref, id);
    app.redraw();
  };
  const read = () => {
    if (!typing) return;
    typing = false;
    const screen = emulator();
    // The line somebody was in is what they mean.
    const at = screen?.cursor()?.y ?? 0;
    mark = { row: (screen ? topRow(screen) : 0) + at, from: null };
    isChosen = false;
    app.redraw();
  };
  const type = () => {
    find.leave();
    typing = true;
    emulator()?.scrollToEnd();
    app.focusPage();
  };
  /** The next shell of the thread, or back to where the page was opened from. */
  const goOn = (words: string) => {
    noteEnd(app, ref);
    const others = mine().filter((each) => each.id !== id);
    const next = others.findLast((each) => each.id < id) ?? others[0];
    if (next) show(next.id);
    else app.leave(page);
    app.say(words);
  };

  const sayEnding = (words: string) => app.say(`${words} Keys go nowhere now.`);
  /**
   * It ended by itself while somebody types. Behind this page letters are commands and Enter sends a message, so the page
   * stays and takes the keys until the hands rest.
   */
  const ended = (words: string) => {
    if (!typing || lastKey.enter || app.clock.now() - lastKey.at >= HANDS_REST_MS) {
      goOn(words);
      return;
    }
    ending = words;
    sayEnding(words);
    const look = () => {
      if (ending === null) return;
      const left = lastKey.at + HANDS_REST_MS - app.clock.now();
      if (left > 0) app.clock.later(left, look);
      else {
        ending = null;
        goOn(words);
      }
    };
    look();
  };

  const make = () =>
    openShell(
      app,
      ref,
      id,
      { columns, rows },
      { ...(action && { action }), onEnd: () => ended(`${label()} ended.`) },
    );

  /** Why nothing gets through to the machine, or null when it does. */
  const away = (): string | null => {
    const host = app.overview().hosts.find((each) => each.environmentId === ref.environmentId);
    if (host === undefined || host.phase === "connected") return null;
    return host.phase === "connecting" || host.phase === "reconnecting"
      ? "connecting"
      : "not connected";
  };

  const machine = () =>
    app.overview().hosts.find((each) => each.environmentId === ref.environmentId)?.label ??
    "The machine";

  const dataOf = (event: TerminalEvent): string => {
    if (event.type === "key") return emulator()?.key(event) ?? "";
    return event.type === "paste" ? (emulator()?.paste(event.text) ?? "") : "";
  };
  const sendEarly = () => {
    if (early.length === 0 || shell === null || emulator() === null) return;
    const data = early.map(dataOf).join("");
    early = [];
    if (data !== "") shell.terminal.write(data);
  };
  const send = (event: TerminalEvent): boolean => {
    if (event.type === "key" && leadsOut(app, event)) return false;
    const isInput = event.type === "key" || event.type === "paste";
    if (isInput)
      lastKey = { at: app.clock.now(), enter: event.type === "key" && event.key === "enter" };
    if (ending !== null) {
      // Enter takes an old notice away, and this one still holds.
      if (isInput) sayEnding(ending);
      return isInput;
    }
    if (isInput) noteTyping(app, ref);
    if (emulator() === null && away() === null) {
      if (isInput) early = [...early, event];
      return isInput;
    }
    sendEarly();
    const data = dataOf(event);
    if ((data === "" && away() === null) || shell === null) return isInput;
    if (away() !== null) {
      // Nothing else can be reached now, so this key is ours for the moment.
      if (event.type === "key" && nameOf(event) === "ctrl+r") return false;
      app.fail(
        `${machine()} is not connected, so nothing reaches the shell. It goes on there.`,
        () => app.client.retry(ref.environmentId),
      );
      return true;
    }
    emulator()?.scrollToEnd();
    shell.terminal.write(data);
    return true;
  };

  const textOfMark = () => {
    const [first, last] = rangeOf(mark);
    return emulator()?.textOf(first, last) ?? "";
  };

  const drawFound = (surface: Surface, from: number, top: number) => {
    const { query, matches } = find.look();
    const lines = emulator()?.lines() ?? [];
    for (const match of matches) {
      const y = match.row - top - from;
      if (y < 0 || y >= surface.height) continue;
      const text = (lines[match.row - top]?.spans ?? []).map((span) => span.text).join("");
      surface.text(
        measure(text.slice(0, match.at)),
        y,
        text.slice(match.at, match.at + query.length),
        match === find.current() ? { paper: "selected", bold: true } : { underline: true },
      );
    }
  };

  const body = (surface: Surface, view: PageView) => {
    // A sheet or the line of find covers a part for a while. The shell keeps its size.
    if (app.isFree() && find.line() === null) ({ width: columns, height: rows } = surface);
    if (shell === null) shell = make();
    else shell.fit({ columns, rows });
    shell.adapt();
    const screen = emulator();
    const problem = shell.problem();
    if (screen === null) {
      const slow = app.clock.now() - asked >= LOADING_AFTER_MS;
      const words =
        problem ??
        (away() === "not connected" ? `${machine()} is not connected.` : slow ? "Loading" : "");
      surface.text(3, 1, words, problem === null ? QUIET : { ink: "failed" }, surface.width - 4);
      if (!slow) app.clock.later(LOADING_AFTER_MS, () => app.redraw("data"));
      return { above: 0, below: 0 };
    }
    sendEarly();
    find.look();
    const lines = screen.lines();
    const { above, below } = screen.scrolled();
    // What was marked can be cleared away.
    const end = above + lines.length + below - 1;
    if (mark.row > end || (mark.from ?? 0) > end) mark = { row: Math.max(0, end), from: null };
    const cursor = screen.cursor();
    const writes = typing && view.active;
    // With less room than the shell has, the row that matters stays in sight.
    const wanted = typing ? (cursor?.y ?? lines.length - 1) : mark.row - above;
    const from = Math.max(0, Math.min(wanted - surface.height + 1, lines.length - surface.height));
    const area = { x: 0, y: 0, width: surface.width, height: surface.height };
    const [first, last] = rangeOf(mark);
    lines.slice(from, from + surface.height).forEach((line, y) => {
      const at = above + from + y;
      const isMarked = !typing && view.active && at >= first && at <= last;
      surface.line(y, isMarked ? { ...line, paper: "marked" } : line);
    });
    if (find.line()) drawFound(surface, from, above);
    if (writes && cursor)
      // A block is only what the program did not choose. Then the person's own cursor is right.
      surface.cursor(
        cursor.x,
        cursor.y - from,
        cursor.shape === "block" ? undefined : cursor.shape,
      );
    const toProgram = writes && screen.takesMouse();
    if (!toProgram) surface.selectable(area);
    surface.hit(area, (event) => {
      const wheel = event.action === "wheel-up" ? -1 : event.action === "wheel-down" ? 1 : 0;
      const data = writes ? screen.mouse({ ...event, y: event.y + from }) : null;
      if (data !== null) {
        shell?.terminal.write(data);
        return true;
      }
      if (wheel !== 0) set(scrollBy(screen, lines.length, mark, wheel * WHEEL_ROWS));
      else if (event.action === "press" && event.button === "left") {
        app.focusPage();
        if (!typing) choose({ row: above + from + event.y, from: null });
      }
      return true;
    });
    return {
      above: above + from,
      below: below + Math.max(0, lines.length - from - surface.height),
    };
  };

  const title = () => {
    const all = mine();
    const place = all.findIndex((each) => each.id === id);
    const name = label();
    const plain = /^Terminal \d+$/u.test(name);
    const of = all.length > 1 && place >= 0 ? `${place + 1} of ${all.length}` : "";
    const thread = app.rowOf(ref);
    const size = shell?.terminal.get().size;
    const isShared = size != null && (size.columns < columns || size.rows < rows);
    return {
      text: plain && of !== "" ? `Terminal ${of}` : name,
      always: true,
      // Before the place, which a narrow window cuts.
      ...(!away() && placeOf(app, thread)),
      more: [
        ...(away() ? [inked(`${away()}   `, "woke"), quiet(placeName(app, thread))] : []),
        quiet(
          [plain ? "" : of, thread?.branch]
            .filter(Boolean)
            .map((each) => `, ${each}`)
            .join(""),
        ),
        ...(isShared && away() === null
          ? [quiet(`   ${size.columns}x${size.rows}, as small as the smallest viewer`)]
          : []),
      ],
    };
  };

  const hints = (): ReadonlyArray<HintEntry> => {
    if (typing) return [{ id: "terminal.toggle", label: "leave the shell" }];
    if (find.line())
      return [
        { id: "page.enter", label: "older" },
        { keys: "↑↓", label: "older, newer" },
        { id: "page.back", label: "back" },
        { id: "page.other", label: "read from here" },
      ];
    return [
      { id: "page.enter", label: "type" },
      "terminal.toggle",
      ...(away() === null ? [] : ["app.goOn"]),
      { keys: "PgUp", label: "scroll" },
      "page.copy",
      ...(mine().length > 1 ? [{ id: "page.jump", label: "other terminal" }] : []),
      "terminal.browse",
      "terminal.quote",
      "terminal.end",
      "terminal.ctrlT",
    ];
  };

  const step = (by: number) => {
    const screen = emulator();
    if (screen) choose(moveTo(screen, height(), { ...mark, from: null }, mark.row + by));
  };
  /** What `i` takes, and what to call it. */
  const toQuote = (): { readonly rows: Rows; readonly what: string | null } | null => {
    const screen = emulator();
    if (screen === null) return null;
    const all = screen.rows();
    if (isChosen) {
      const rows = withoutEmpty(all, rangeOf(mark));
      return rows && { rows, what: null };
    }
    const top = topRow(screen);
    const sight = [top, top + height() - 1] as const;
    if (!screen.isFullScreen()) {
      // The prompt can be out of sight.
      screen.scrollToEnd();
      const at = topRow(screen) + (screen.cursor()?.y ?? height() - 1);
      const told = screen.lastCommand();
      const rows = told ? withoutEmpty(all, told) : lastCommand(all, at);
      if (rows) return { rows, what: "The last command" };
    }
    const rows = withoutEmpty(all, sight);
    return rows && { rows, what: "What was in sight" };
  };

  const page: TerminalPage = {
    key: `terminal:${ref.environmentId}:${ref.threadId}`,
    place: "wide",
    thread: () => ref,
    id: () => id,
    isTyping: () => typing,
    type,
    read,
    show,
    title,
    hints,
    body,
    shell: { typing: () => typing, send },
    places: () =>
      typing
        ? ["terminal:write", "terminal"]
        : find.line()
          ? ["terminal:find", "terminal"]
          : ["terminal:read", "terminal", "read"],
    marked: () => ["terminal"],
    status: () => ({
      left: find.line() ? [bold("Find"), quiet(`  ${find.words()}`)] : [],
      right: [],
    }),
    line: () => {
      const state = find.line();
      return state === null
        ? null
        : {
            state,
            placeholder: "Text in this terminal",
            focused: true,
            change: find.change,
            focus: () => {},
          };
    },
    moves: {
      step: (by) => {
        if (find.line()) find.go(by < 0 ? "older" : "newer");
        else step(by);
        app.redraw();
      },
      turn: (by) => {
        const screen = emulator();
        const turn = by * Math.max(1, height() - 2);
        if (screen) set(scrollBy(screen, height(), { ...mark, from: null }, turn));
      },
      edge: (to) => {
        const screen = emulator();
        if (!screen) return;
        if (to === "start") {
          set(moveTo(screen, height(), { row: 0, from: null }, 0));
          return;
        }
        screen.scrollToEnd();
        set({ row: topRow(screen) + (screen.cursor()?.y ?? height() - 1), from: null });
      },
      jump: (by) => {
        const all = mine();
        const at = all.findIndex((each) => each.id === id);
        const next = all[(at + by + all.length) % Math.max(1, all.length)];
        if (next && next.id !== id) show(next.id);
        else app.say("This thread has no other terminal. ^K “New terminal” starts one.");
      },
      enter: () => {
        if (find.line()) find.go("older");
        else type();
        app.redraw();
      },
      other: () => {
        find.leave();
        app.redraw();
      },
      copy: () => {
        const text = textOfMark();
        const [first, last] = rangeOf(mark);
        app.copy(text, first === last ? "Line" : count(last - first + 1, "row"));
      },
      find: () => {
        find.begin();
        app.redraw();
      },
    },
    extend: (by) => {
      const screen = emulator();
      if (screen)
        choose(
          moveTo(screen, height(), { row: mark.row, from: mark.from ?? mark.row }, mark.row + by),
        );
    },
    hasMarked: () => isChosen,
    quote: () => {
      const found = toQuote();
      if (found === null) {
        app.fail(
          isChosen
            ? "These rows are empty. Shift+↑↓ marks others."
            : "There is nothing in this terminal yet.",
        );
        return;
      }
      const [first, last] = found.rows;
      const part = partOf(label(), (emulator()?.rows() ?? []).slice(first, last + 1), first + 1);
      const handle = app.client.open(ref);
      const before = withContexts(handle.draft.get().trimEnd(), fromText);
      const piece = ofPiece(terminalPiece(part));
      const space = fromText(isEmpty(before) || /\s$/u.test(before.text) ? "" : " ");
      handle.draft.set(textOf(join(before, space, piece, fromText(" "))));
      handle.close();
      const rows = count(last - first + 1, "row");
      const what = found.what === null ? rows : `${found.what}, ${rows},`;
      toBox(app, ref, `${what} in your next message. Nothing is sent yet.`);
    },
    sendCtrlT: () => {
      shell?.terminal.write(CTRL_T);
      type();
    },
    clear: () => {
      const now = shell;
      if (now) void app.act(() => now.terminal.clear(), { say: "Terminal cleared." });
    },
    end: () => {
      const now = shell;
      if (!now) return;
      const name = label();
      const run = () => void app.act(() => now.terminal.end(), { busy: `Closing ${name}` });
      askToEnd(app, name, row()?.running === true, run);
    },
    link: () => LINK.exec(textOfMark())?.[0].replace(/[.,;:!?]+$/u, "") ?? null,
    browse: () => browse(app, page.link()),
    copyAll: () => app.copy(emulator()?.rows().join("\n").trimEnd() ?? "", "Everything"),
    goOn: () =>
      shell?.problem() == null ? null : { words: "try again", run: () => show(id, action) },
    back: () => {
      if (find.line() === null) return false;
      find.leave();
      return true;
    },
    shown: () => report(true),
    hidden: () => report(false),
    close: drop,
  };
  /** Programs that want to know whether somebody looks. */
  const report = (focused: boolean) => {
    const data = emulator()?.focus(focused) ?? "";
    if (data !== "" && away() === null) shell?.terminal.write(data);
  };
  remember(app, ref, id);
  return page;
}
