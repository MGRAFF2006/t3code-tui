/** One shell with its screen. The shell belongs to T3 and goes on without us; the screen is made again from its output. */
import type { ProjectAction, Terminal, TerminalSize } from "../../client/areas/terminals/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { Capabilities } from "../../term/types.ts";
import type { Emulator } from "../../ui/emulator/emulator.ts";
import type { App } from "../types.ts";

export interface Shell {
  readonly id: string;
  readonly terminal: Terminal;
  /** Null until it is loaded and the first output is there. */
  readonly emulator: () => Emulator | null;
  readonly problem: () => string | null;
  /** Goes up with everything that may have changed the text. */
  readonly version: () => number;
  /** Before each frame: the room there is, and what the screen can show. */
  readonly fit: (size: TerminalSize) => void;
  readonly adapt: () => void;
  readonly close: () => void;
}

export function openShell(
  app: App,
  ref: ThreadRef,
  id: string,
  size: TerminalSize,
  options: { readonly action?: ProjectAction; readonly onEnd: () => void },
): Shell {
  const { terminalShell, terminalFolder } = app.settings();
  const terminal = app.client.terminal(ref, id, size, options.action, {
    shell: terminalShell,
    folder: terminalFolder,
  });
  let emulator: Emulator | null = null;
  let filled = false;
  let failure: string | null = null;
  let version = 0;
  let closed = false;
  let wanted = size;
  let shown: Capabilities = app.capabilities();
  let stopOutput = () => {};
  /** A shell that had ended before is started again, so only an end that somebody sees is one. */
  let ran = false;

  const takeSize = () => {
    const real = terminal.get().size;
    if (real) emulator?.resize(real.columns, real.rows);
  };
  const watch = () => {
    const { status } = terminal.get();
    if (status === "running") ran = true;
    takeSize();
    app.redraw("data");
    if (status === "ended" && ran) {
      ran = false;
      options.onEnd();
    }
  };
  const stopState = terminal.subscribe(watch);
  if (terminal.get().status === "running") ran = true;

  const load = async () => {
    const { createEmulator } = await import("../../ui/emulator/emulator.ts");
    const made = await createEmulator({
      ...(terminal.get().size ?? size),
      capabilities: shown,
      onReply: (data) => terminal.reply(data),
    });
    if (closed) {
      made.close();
      return;
    }
    emulator = made;
    takeSize();
    stopOutput = terminal.output((chunk) => {
      made.write(chunk);
      filled = true;
      version += 1;
      app.redraw("data");
    });
    app.redraw("data");
  };
  void load().catch((error: unknown) => {
    failure = `The terminal could not be shown: ${error instanceof Error ? error.message : String(error)}`;
    app.redraw("data");
  });

  return {
    id,
    terminal,
    emulator: () => (filled ? emulator : null),
    problem: () => failure ?? terminal.get().problem,
    version: () => version,
    fit: (next) => {
      if (next.columns === wanted.columns && next.rows === wanted.rows) return;
      wanted = next;
      terminal.resize(next);
    },
    adapt: () => {
      const now = app.capabilities();
      if (now === shown) return;
      shown = now;
      emulator?.setCapabilities(now);
    },
    close: () => {
      closed = true;
      stopOutput();
      stopState();
      terminal.close();
      emulator?.close();
      emulator = null;
    },
  };
}
