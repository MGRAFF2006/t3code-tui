import { afterEach, beforeEach, expect, it, vi } from "@effect/vitest";
import type { Env } from "./capabilities.ts";
import type { TerminalIo } from "./io.ts";
import type { OpenDesktop } from "./desktop.ts";
import { openTerminal } from "./terminal.ts";
import type { CellStyle, TerminalEvent } from "./types.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const STYLE: CellStyle = {
  fg: [255, 135, 0],
  bg: null,
  bold: true,
  dim: false,
  italic: false,
  reverse: false,
  strike: false,
  underline: "curly",
  link: null,
};

/** A terminal that keeps what it is sent, answers like Ghostty and can stop reading. */
function fakeTerminal(
  options: { readonly env?: Env; readonly answers?: boolean; readonly desktop?: OpenDesktop } = {},
) {
  let input: ((bytes: Uint8Array) => void) | null = null;
  let waiting = "";
  const screen = { written: "", room: Infinity, cooked: 0 };
  const type = (text: string) => input?.(Buffer.from(text, "utf8"));
  const io: TerminalIo = {
    size: () => ({ columns: 80, rows: 24 }),
    write(bytes) {
      const taken = Math.min(screen.room, bytes.length);
      screen.room -= taken;
      const text = Buffer.from(bytes.subarray(0, taken)).toString("utf8");
      screen.written += text;
      if (options.answers !== false && text.endsWith("\x1b[c")) waiting += "\x1b[?62;22;52c";
      return taken;
    },
    read() {
      const bytes = waiting === "" ? null : Buffer.from(waiting, "utf8");
      waiting = "";
      return bytes;
    },
    open: (onData) => void (input = onData),
    close: () => void (input = null),
    cooked: () => void screen.cooked++,
    sleep: (milliseconds) => void vi.advanceTimersByTime(milliseconds),
  };
  const terminal = openTerminal({
    io,
    env: options.env ?? { TERM: "xterm-256color" },
    ...(options.desktop && { desktop: options.desktop }),
  });
  const events: Array<TerminalEvent> = [];
  terminal.onEvent((event) => events.push(event));
  return { terminal, screen, events, type };
}

it("switches off all that it switched on, once, and swallows what is still coming", () => {
  const { terminal, screen, type } = fakeTerminal();
  terminal.writeFrame("hello", { x: 0, y: 0 });
  type("\x1b[?2027;2$y\x1b[?2031;2$y\x1b[?2048;1$y\x1b[?62;22c");
  terminal.restore();
  terminal.restore();
  const left = screen.written.slice(screen.written.lastIndexOf("\x1b[?1049l") - 200);
  const on = [...screen.written.matchAll(/\x1b\[\?(\d+)h/g)].map((found) => found[1]!);
  for (const mode of new Set(on)) {
    const off = mode === "7" || mode === "25" ? `\x1b[?${mode}h` : `\x1b[?${mode}l`;
    expect(left).toContain(off);
  }
  expect(on).toContain("2031");
  // It was on before us.
  expect(screen.written).not.toMatch(/\x1b\[\?2048[hl]/);
  expect(left).toContain("\x1b[<u");
  expect(screen.written).toContain("\x1b[6 q");
  expect(left).toContain("\x1b[0 q");
  expect(screen.written.split("\x1b[?1049l")).toHaveLength(2);
  expect(screen.cooked).toBe(1);
});

it("leaves the screen alone if nothing was drawn", () => {
  const { terminal, screen } = fakeTerminal();
  terminal.restore();
  expect(screen.written).toBe("");
});

it("draws the first frame before any answer and says when answers change the picture", () => {
  const { terminal, events, type } = fakeTerminal();
  expect(terminal.writeFrame("hello", null)).toBe(true);
  expect(terminal.encode.style(STYLE, null)).toBe("\x1b[0;1;4;38;5;208m");
  type("\x1b]11;rgb:ff/ff/ff\x1b\\\x1bP1$r0;4:3;48:2::1:2:3m\x1b\\\x1b[?62;22c");
  expect(events).toEqual([{ type: "changed" }]);
  expect(terminal.capabilities.dark).toBe(false);
  expect(terminal.encode.style(STYLE, null)).toBe("\x1b[0;1;4:3;38;2;255;135;0m");
  // Late, long after the first round.
  type("\x1b]11;rgb:00/00/00\x1b\\");
  vi.advanceTimersByTime(200);
  expect(events).toEqual([{ type: "changed" }, { type: "changed" }]);
  expect(terminal.capabilities.dark).toBe(true);
});

it("asks for the colours again when the terminal says that light and dark changed", () => {
  const { terminal, screen, events, type } = fakeTerminal();
  terminal.writeFrame("hello", null);
  type("\x1b]11;rgb:00/00/00\x1b\\\x1b[?2031;2$y\x1b[?62;22c");
  type("\x1b[?62;22c");
  events.length = 0;
  screen.written = "";
  type("\x1b[?997;2n");
  expect(screen.written).toContain("\x1b]11;?");
  type("\x1b]11;rgb:ff/ff/ff\x1b\\\x1b[?62;22c");
  expect(events).toEqual([{ type: "changed" }]);
  expect(terminal.capabilities.dark).toBe(false);
});

it("refuses frames while the terminal takes nothing, then asks for the newest", () => {
  const { terminal, screen } = fakeTerminal();
  const drained = vi.fn();
  terminal.onDrain(drained);
  terminal.writeFrame("first", null);
  screen.room = 10;
  expect(terminal.writeFrame("second", null)).toBe(true);
  expect(terminal.writeFrame("third", null)).toBe(false);
  vi.advanceTimersByTime(50);
  expect(drained).not.toHaveBeenCalled();
  screen.room = Infinity;
  vi.advanceTimersByTime(50);
  expect(drained).toHaveBeenCalledTimes(1);
  expect(screen.written).toContain("second");
  expect(screen.written).not.toContain("third");
});

it("asks for a frame again when one was refused while the terminal was lent out", async () => {
  const { terminal, screen } = fakeTerminal();
  terminal.writeFrame("before", null);
  let waits = false;
  terminal.onDrain(() => {
    if (waits) waits = !terminal.writeFrame("after", null);
  });
  await terminal.suspend(async () => {
    waits = !terminal.writeFrame("meanwhile", null);
  });
  expect(screen.written).not.toContain("meanwhile");
  expect(screen.written.slice(screen.written.lastIndexOf("\x1b[?1049h"))).toContain("after");
});

it("holds frames back when a slow link has not shown the earlier ones", () => {
  const { terminal, type } = fakeTerminal();
  const drained = vi.fn();
  terminal.onDrain(drained);
  terminal.writeFrame("first", null);
  vi.advanceTimersByTime(200);
  type("\x1b[0n\x1b[?62;22c");
  expect(terminal.roundTrip).toBe(200);
  const big = "x".repeat(4_000);
  expect(terminal.writeFrame(big, null)).toBe(true);
  // Within one round trip nothing can have come back, so this says nothing yet.
  vi.advanceTimersByTime(150);
  expect(terminal.writeFrame(big, null)).toBe(true);
  vi.advanceTimersByTime(150);
  expect(terminal.writeFrame(big, null)).toBe(false);
  type("\x1b[0n");
  expect(drained).toHaveBeenCalledTimes(1);
  expect(terminal.writeFrame(big, null)).toBe(true);
});

it("says which notification was clicked, and takes them back", () => {
  const { terminal, screen, events, type } = fakeTerminal();
  terminal.writeFrame("", null);
  type("\x1bP>|kitty(0.51.1)\x1b\\\x1b[?62;22c");
  terminal.notify("Input needed", "Which format?", "thread");
  const number = /99;i=([^:]+):d=0:a=report;Input needed/.exec(screen.written)![1]!;
  events.length = 0;
  type(`\x1b]99;i=${number};\x1b\\`);
  expect(events).toEqual([{ type: "notification", id: "thread" }]);
  terminal.clearNotifications();
  expect(screen.written).toContain(`99;i=${number}:p=close;`);
});

it("asks the desktop only where the terminal has no notifications", async () => {
  const told: Array<string> = [];
  const desktop: OpenDesktop = async (_, { click }) => ({
    kind: "desktop",
    notify: (title, body, id) => {
      told.push(`${title}: ${body}`);
      click(id);
    },
    clear: () => void told.push("cleared"),
    stop: () => void told.push("stopped"),
  });
  const kitty = fakeTerminal({ desktop });
  kitty.type("\x1bP>|kitty(0.51.1)\x1b\\\x1b[?62;22c");
  await vi.advanceTimersByTimeAsync(0);
  expect(kitty.terminal.capabilities.notifications).toBe("terminal");
  const { terminal, events, type } = fakeTerminal({ desktop });
  type("\x1b[?62;22c");
  await vi.advanceTimersByTimeAsync(0);
  expect(terminal.capabilities.notifications).toBe("desktop");
  terminal.notify("Input needed", "Which format?", "thread");
  expect(events.at(-1)).toEqual({ type: "notification", id: "thread" });
  terminal.restore();
  expect(told).toEqual(["Input needed: Which format?", "stopped"]);
});

it("never sends control characters from outside", async () => {
  const { terminal, screen, type } = fakeTerminal();
  terminal.writeFrame("", null);
  type("\x1bP>|iTerm2 3.6.6\x1b\\\x1b[?62;22c");
  await vi.advanceTimersByTimeAsync(0);
  screen.written = "";
  terminal.setTitle("a\x1b]52;c;bad\x07b");
  terminal.notify("t\x1b\\", "b\x9c\n", "1");
  expect(screen.written).toBe("\x1b]2;a ]52;c;bad b\x1b\\\x1b]9;t \\: b \x1b\\");
  const link = terminal.encode.style({ ...STYLE, link: "https://a.de/ü\x1b\\\x1b[2J" }, STYLE);
  expect(link).toBe("\x1b]8;;https://a.de/%C3%BC%5C%5B2J\x1b\\");
});

it.each<[env: Env, wanted: string]>([
  [{ TERM: "xterm-256color", COLORTERM: "truecolor" }, "38;2;255;135;0"],
  [{ TERM: "xterm-256color" }, "38;5;208"],
  [{ TERM: "tmux-256color" }, "38;2;255;135;0"],
  [{ TERM: "linux" }, "91"],
  [{ TERM: "xterm-256color", COLORTERM: "truecolor", NO_COLOR: "1" }, ""],
  [{ TERM: "xterm-256color", COLORTERM: "truecolor", NO_COLOR: "" }, "38;2;255;135;0"],
])("reduces a colour for %o", (env, wanted) => {
  const { terminal } = fakeTerminal({ env });
  const style = { ...STYLE, underline: "none" as const };
  expect(terminal.encode.style(style, null)).toBe(`\x1b[0;1${wanted === "" ? "" : `;${wanted}`}m`);
});
