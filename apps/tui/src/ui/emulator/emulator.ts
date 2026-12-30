/**
 * A terminal inside ours, for the shells T3 keeps. It is the same Ghostty core as in the web and desktop app, so
 * programs behave the same everywhere. Loading takes about a tenth of a second: do it when a terminal is opened.
 */
import type { GhosttySnapshot, GhosttyTheme } from "@t3tools/terminal-ghostty/core";

import type { Capabilities, Cursor, KeyEvent, MouseEvent } from "../../term/types.ts";
import type { Line } from "../types.ts";
import { createCommands, type Rows } from "./commands.ts";
import { browserKey, mouseButton } from "./keys.ts";
import { colorOf, createRowReader, paletteOf } from "./rows.ts";

export interface EmulatorOptions {
  readonly columns: number;
  readonly rows: number;
  /** `renderer.capabilities`: programs that ask for colours get those of the person's terminal. */
  readonly capabilities: Capabilities;
  /** Answers to questions of the program, for `Terminal.reply`. */
  readonly onReply: (data: string) => void;
}

export interface EmulatorChunk {
  readonly data: string;
  readonly reset: boolean;
  readonly answer: boolean;
}

export interface Emulator {
  /** Output of the program. Draw afterwards. */
  write(chunk: EmulatorChunk): void;
  resize(columns: number, rows: number): void;
  /** After `changed` of the terminal or another theme. */
  setCapabilities(capabilities: Capabilities): void;
  /** One line per row, to draw from the left edge with `surface.line`. The same objects while nothing changed. */
  lines(): ReadonlyArray<Line>;
  /** Null while the program hides it or it is scrolled away. */
  cursor(): Cursor | null;
  /** Rows out of sight above and below. */
  scrolled(): { readonly above: number; readonly below: number };
  /** Negative is up. */
  scroll(rows: number): void;
  scrollToEnd(): void;
  /** A program such as an editor has the whole screen. It has no scrollback. */
  isFullScreen(): boolean;
  /** The program wants the mouse. Then use `mouse` instead of selecting text. */
  takesMouse(): boolean;
  /** What to send for a key, in the form the program asked for. Empty if there is nothing to send. */
  key(event: KeyEvent): string;
  paste(text: string): string;
  focus(focused: boolean): string;
  /** What to send, or null if the program does not want it. x and y count from the top left of the screen. */
  mouse(event: MouseEvent): string | null;
  /** The text of these rows, counted from the start of the scrollback, with wrapped rows joined. Empty for rows that are gone. */
  textOf(from: number, to: number): string;
  /** Every row from the start of the scrollback, for searching. */
  rows(): ReadonlyArray<string>;
  /** The last command with its output, where the shell tells. */
  lastCommand(): Rows | null;
  close(): void;
}

/** Programs only see these in reports about pixels. */
const CELL = { width: 10, height: 20 } as const;
const SHAPES = ["bar", "block", "underline", "block"] as const;
/** A program that says "wait, more is coming" and then hangs does not freeze the picture. */
const LONGEST_WAIT = 500;
const WHEEL_ROWS = 3;
/** Ghostty's name for coordinates that count from the start of the scrollback. */
const SCREEN = 2;

function themeOf({ foreground, background, dark, ...rest }: Capabilities): GhosttyTheme {
  const text = colorOf(foreground ?? (dark ? [228, 230, 235] : [32, 33, 39]));
  const ground = colorOf(background ?? (dark ? [16, 17, 20] : [252, 252, 253]));
  const palette = paletteOf({ foreground, background, dark, ...rest });
  return { foreground: text, background: ground, cursor: text, palette };
}

const runsFromSource = (url: string) => url.endsWith(".ts");

export async function createEmulator(options: EmulatorOptions): Promise<Emulator> {
  if (runsFromSource(import.meta.url)) await (await import("./source.ts")).teachImports();
  const { GhosttyTerminalCore } = await import("@t3tools/terminal-ghostty/core");
  let { columns, rows, capabilities } = options;
  let answers = true;
  const core = await GhosttyTerminalCore.create(
    columns,
    rows,
    CELL.width,
    CELL.height,
    themeOf(capabilities),
    (data) => {
      if (answers) options.onReply(data);
    },
  );
  let snapshot: GhosttySnapshot | null = null;
  let stale = true;
  let waitingSince: number | null = null;
  let readRow: ReturnType<typeof createRowReader> | null = null;
  let shown: ReadonlyArray<Line> = [];
  let held = false;

  const changed = () => {
    stale = true;
  };
  function look(): GhosttySnapshot {
    if (snapshot !== null) {
      if (!stale) return snapshot;
      if (core.isSynchronizedOutput()) {
        waitingSince ??= performance.now();
        if (performance.now() - waitingSince < LONGEST_WAIT) return snapshot;
        core.endSynchronizedOutput();
      }
    }
    waitingSince = null;
    stale = false;
    const before = snapshot;
    const next = (snapshot = core.snapshot());
    const sameColors =
      before !== null &&
      JSON.stringify([before.foreground, before.background]) ===
        JSON.stringify([next.foreground, next.background]);
    if (readRow === null || !sameColors)
      readRow = createRowReader(next.foreground, next.background, capabilities);
    else if (next.dirtyRows.size === 0) return next;
    shown = next.rowData.map(readRow);
    return next;
  }

  /** Asks for the selected text and takes the selection away again. */
  function selected(unwrap: boolean): string {
    const text = core.selectionText({ unwrap });
    core.clearSelection();
    changed();
    return text;
  }

  const lastRow = () => (core.scrollbarState()?.total ?? rows) - 1;
  const textOf = (from: number, to: number): string => {
    // The rows can be fewer than a moment ago: cleared, smaller, or a program took the screen. Asking the core for one that is
    // not there is an error.
    const last = lastRow();
    if (from > last || to < from) return "";
    core.setSelection(
      { x: 0, y: from, tag: SCREEN },
      { x: columns - 1, y: Math.min(to, last), tag: SCREEN },
    );
    return selected(true);
  };
  const commands = createCommands({
    write: (data) => {
      core.write(data);
      changed();
    },
    row: () => (core.isAlternateScreen() ? null : lastRow() - rows + 1 + look().cursorY),
    text: (row) => textOf(row, row),
    last: lastRow,
  });

  return {
    write({ data, reset, answer }) {
      changed();
      if (reset) {
        core.resetAndWrite("");
        commands.reset();
      }
      answers = answer && !reset;
      try {
        commands.write(data);
      } finally {
        answers = true;
      }
    },
    resize(nextColumns, nextRows) {
      if (nextColumns === columns && nextRows === rows) return;
      columns = nextColumns;
      rows = nextRows;
      core.resize(columns, rows, CELL.width, CELL.height);
      changed();
    },
    setCapabilities(next) {
      capabilities = next;
      core.setTheme(themeOf(next));
      readRow = null;
      changed();
    },
    lines() {
      look();
      return shown;
    },
    cursor() {
      const { cursorVisible, cursorX, cursorY, cursorStyle } = look();
      if (!cursorVisible) return null;
      return { x: cursorX, y: cursorY, shape: SHAPES[cursorStyle] ?? "block" };
    },
    scrolled() {
      const bar = core.scrollbarState();
      if (bar === null) return { above: 0, below: 0 };
      return { above: bar.offset, below: Math.max(0, bar.total - bar.offset - bar.len) };
    },
    scroll(by) {
      core.scroll(by);
      changed();
    },
    scrollToEnd() {
      core.scrollToBottom();
      changed();
    },
    isFullScreen: () => core.isAlternateScreen(),
    takesMouse: () => core.isMouseTracking(),
    key(event) {
      // Whole words come from input methods, which no key stands for.
      const letters = event.text === null ? 0 : [...event.text].length;
      return letters > 1 ? event.text! : core.encodeKey(browserKey(event));
    },
    paste: (text) => core.encodePaste(text),
    focus: (focused) => core.encodeFocus(focused),
    mouse(event) {
      const wheel = event.action === "wheel-up" || event.action === "wheel-down";
      if (!core.isMouseTracking()) {
        // Pagers and editors without mouse support scroll by arrow keys.
        if (!wheel || !core.isAlternateScreen()) return null;
        const letter = event.action === "wheel-up" ? "A" : "B";
        return `\x1b${core.isApplicationCursorKeys() ? "O" : "["}${letter}`.repeat(WHEEL_ROWS);
      }
      if (event.action === "press" || event.action === "drag") held = true;
      if (event.action === "release") held = false;
      const report = core.encodeMouse({
        action:
          event.action === "release"
            ? "release"
            : event.action === "press" || wheel
              ? "press"
              : "motion",
        button: mouseButton(event),
        mods: (event.shift ? 1 : 0) | (event.ctrl ? 2 : 0),
        x: (Math.max(0, event.x) + 0.5) * CELL.width,
        y: (Math.max(0, event.y) + 0.5) * CELL.height,
        screenWidth: columns * CELL.width,
        screenHeight: rows * CELL.height,
        cellWidth: CELL.width,
        cellHeight: CELL.height,
        cols: columns,
        rows,
        paddingLeft: 0,
        paddingRight: 0,
        paddingTop: 0,
        paddingBottom: 0,
        anyButtonPressed: held,
      });
      // The oldest form has bytes that no text can carry. It ends at column 95, so nobody misses it.
      return report.binary ? "" : report.data;
    },
    textOf,
    lastCommand: commands.last,
    rows() {
      core.selectAll();
      return selected(false).split("\n");
    },
    close: () => core.dispose(),
  };
}
