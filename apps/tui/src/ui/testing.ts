/**
 * A screen in memory. `send` events, read `text`, `row` or `cell`, and compare the whole with a stored screen:
 * `await expect(screen.snapshot()).toMatchFileSnapshot("./screens/list-80x24.txt")`.
 */
import { createEncoder } from "../term/encoder.ts";
import type {
  Capabilities,
  Cursor,
  KeyEvent,
  MouseEvent,
  Terminal,
  TerminalEvent,
} from "../term/types.ts";
import { createRenderer, type OwnRenderer, type RendererOptions } from "./renderer.ts";
import { glyphText, REST } from "./screen/grid.ts";
import { type Meaning, meaningOf } from "./screen/style.ts";
import { VirtualTerminal } from "./screen/virtual-terminal.ts";

export const TEST_CAPABILITIES: Capabilities = {
  colors: "true",
  unicode: true,
  dark: true,
  foreground: [228, 230, 235],
  background: [16, 17, 20],
  palette: null,
  fullKeyboard: true,
  synchronizedOutput: true,
  styledUnderline: true,
  links: true,
  clipboardWrite: "yes",
  notifications: "terminal",
  focusEvents: true,
  progress: true,
  images: null,
  cellPixels: { width: 10, height: 20 },
  graphemeWidths: true,
  variationWidths: true,
  pointerShapes: true,
  multiplexer: null,
};

/** `key("ctrl+k")`, `key("a")`, `key("shift+up")`. */
export function key(name: string): KeyEvent {
  const parts = name === "+" ? ["+"] : name.split("+");
  const last = parts.at(-1)!;
  const has = (modifier: string) => parts.length > 1 && parts.slice(0, -1).includes(modifier);
  const ctrl = has("ctrl");
  const typed = [...last].length === 1 ? last : last === "space" ? " " : null;
  return {
    type: "key",
    key: last.toLowerCase(),
    ctrl,
    alt: has("alt"),
    shift: has("shift") || (typed !== null && typed !== typed.toLowerCase()),
    text: ctrl ? null : typed,
  };
}

export const mouse = (
  action: MouseEvent["action"],
  x: number,
  y: number,
  more: Partial<MouseEvent> = {},
): MouseEvent => ({
  type: "mouse",
  action,
  button: action === "move" || action.startsWith("wheel") ? null : "left",
  x,
  y,
  shift: false,
  ctrl: false,
  clicks: 1,
  ...more,
});

export interface TestCell extends Meaning {
  /** Empty for the second half of a wide character. */
  readonly text: string;
  /** What the terminal was told, for tests of colours. */
  readonly sequence: string;
}

export interface TestScreen {
  readonly terminal: Terminal;
  readonly renderer: OwnRenderer;
  /** Every frame that was written. */
  readonly frames: ReadonlyArray<string>;
  readonly cursor: Cursor | null;
  readonly copied: ReadonlyArray<string>;
  /** Bells, notifications and the progress in the tab. */
  readonly rung: ReadonlyArray<string>;
  /** Events reach everyone who listens to the terminal, then the frame they caused is drawn. */
  send(...events: ReadonlyArray<TerminalEvent>): void;
  click(x: number, y: number): void;
  type(text: string): void;
  resize(columns: number, rows: number): void;
  /** Lets time pass, which draws frames that wait for more data. */
  advance(milliseconds: number): void;
  /** While blocked the terminal takes no frame. */
  block(blocked: boolean): void;
  text(): string;
  row(y: number): string;
  cell(x: number, y: number): TestCell;
  /** Where the text begins, or null. */
  find(text: string): { readonly x: number; readonly y: number } | null;
  /** Text and, below it, the same screen with a letter per style, for a stored screen. */
  snapshot(): string;
}

const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

const nameOf = (style: Meaning) =>
  [
    style.ink,
    style.bold && "bold",
    style.italic && "italic",
    style.strike && "strike",
    style.underline && "underline",
    style.paper && `on ${style.paper}`,
    style.link && `-> ${style.link}`,
  ]
    .filter(Boolean)
    .join(" ");

export function createTestScreen(
  options: {
    readonly columns?: number;
    readonly rows?: number;
    readonly capabilities?: Partial<Capabilities>;
  } & Omit<RendererOptions, "clock"> = {},
): TestScreen {
  let columns = options.columns ?? 80;
  let rows = options.rows ?? 24;
  const capabilities = { ...TEST_CAPABILITIES, ...options.capabilities };
  const shown = new VirtualTerminal(columns, rows);
  const listeners = new Set<(event: TerminalEvent) => void>();
  const drains = new Set<() => void>();
  const frames: Array<string> = [];
  const copied: Array<string> = [];
  const rung: Array<string> = [];
  let cursor: Cursor | null = null;
  let blocked = false;

  let now = 0;
  let soon: Array<() => void> = [];
  const timers = new Set<{ readonly at: number; readonly run: () => void }>();
  const settle = () => {
    while (soon.length > 0) {
      const work = soon;
      soon = [];
      for (const run of work) run();
    }
  };

  const terminal: Terminal = {
    get columns() {
      return columns;
    },
    get rows() {
      return rows;
    },
    capabilities,
    encode: createEncoder(
      () => capabilities,
      (sequence) => sequence,
      () => {},
    ),
    onEvent: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onDrain: (listener) => {
      drains.add(listener);
      return () => drains.delete(listener);
    },
    writeFrame: (bytes, next) => {
      if (blocked) return false;
      shown.write(bytes);
      frames.push(bytes);
      cursor = next;
      return true;
    },
    setTitle: () => {},
    copy: async (text) => {
      copied.push(text);
      return "terminal";
    },
    notify: (title, body) => void rung.push(`${title}: ${body}`),
    clearNotifications: () => {},
    bell: () => void rung.push("bell"),
    progress: (state) => void rung.push(`progress ${state}`),
    suspend: (run) => run(),
    restore: () => {},
  };

  const renderer = createRenderer(terminal, {
    force: {},
    ...options,
    clock: {
      now: () => now,
      soon: (run) => void soon.push(run),
      later: (milliseconds, run) => {
        const timer = { at: now + milliseconds, run };
        timers.add(timer);
        return () => timers.delete(timer);
      },
    },
  });

  const cell = (x: number, y: number): TestCell => {
    const { screen } = renderer;
    const i = y * screen.width + x;
    const glyph = screen.glyphs[i]!;
    return {
      ...meaningOf(screen.styles[i]!),
      text: glyph === REST ? "" : glyphText(glyph),
      sequence: shown.cells[y]![x]!.style,
    };
  };
  const send = (...events: ReadonlyArray<TerminalEvent>) => {
    settle();
    for (const event of events) for (const listener of listeners) listener(event);
    settle();
  };
  const text = () => {
    settle();
    return shown.text();
  };

  return {
    terminal,
    renderer,
    frames,
    copied,
    rung,
    get cursor() {
      settle();
      return cursor;
    },
    send,
    click: (x, y) => send(mouse("press", x, y), mouse("release", x, y)),
    type: (typed) => send(...[...typed].map(key)),
    resize: (nextColumns, nextRows) => {
      columns = nextColumns;
      rows = nextRows;
      shown.resize(columns, rows);
      send({ type: "resize", columns, rows });
    },
    advance: (milliseconds) => {
      settle();
      const end = now + milliseconds;
      for (;;) {
        const next = [...timers].filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers.delete(next);
        now = Math.max(now, next.at);
        next.run();
        settle();
      }
      now = end;
    },
    block: (next) => {
      blocked = next;
      if (blocked) return;
      for (const listener of drains) listener();
      settle();
    },
    text,
    row: (y) => text().split("\n")[y] ?? "",
    cell: (x, y) => {
      settle();
      return cell(x, y);
    },
    find: (wanted) => {
      settle();
      for (let y = 0; y < rows; y++) {
        const cells = shown.cells[y]!;
        for (let x = 0; x < columns; x++)
          if (
            cells
              .slice(x)
              .map((each) => each.text)
              .join("")
              .startsWith(wanted)
          )
            return { x, y };
      }
      return null;
    },
    snapshot: () => {
      settle();
      const styles = new Map<string, string>([["text", " "]]);
      const map: Array<string> = [];
      for (let y = 0; y < rows; y++) {
        let row = "";
        for (let x = 0; x < columns; x++) {
          const name = nameOf(cell(x, y));
          let letter = styles.get(name);
          if (letter === undefined) styles.set(name, (letter = LETTERS[styles.size - 1] ?? "?"));
          row += letter;
        }
        map.push(row.trimEnd());
      }
      const legend = [...styles].slice(1).map(([name, letter]) => `${letter}  ${name}`);
      const where = cursor ? `cursor ${cursor.x},${cursor.y}` : "no cursor";
      const line = "-".repeat(columns);
      return [
        `${columns}x${rows}, ${where}`,
        line,
        shown.text(),
        line,
        ...map,
        line,
        ...legend,
        "",
      ].join("\n");
    },
  };
}
