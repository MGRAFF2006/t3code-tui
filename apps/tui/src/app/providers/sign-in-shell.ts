/** The sign-in program of an agent, which wants a terminal: its screen, and the keys for it. */
import type { SignIn } from "../../client/areas/providers/types.ts";
import type { TerminalEvent } from "../../term/types.ts";
import type { Emulator } from "../../ui/emulator/emulator.ts";
import { QUIET } from "../../ui/blocks/text.ts";
import type { Surface } from "../../ui/types.ts";
import { leadsOut } from "../keys/rules.ts";
import type { App } from "../types.ts";

export interface SignInShell {
  /** After the state changed: shows new output. */
  readonly take: () => void;
  readonly isTyping: () => boolean;
  readonly type: () => void;
  readonly send: (event: TerminalEvent) => boolean;
  readonly draw: (
    surface: Surface,
    active: boolean,
  ) => { readonly above: number; readonly below: number };
  readonly close: () => void;
}

export function createSignInShell(app: App, account: SignIn): SignInShell {
  let emulator: Emulator | null = null;
  let loading = false;
  let closed = false;
  let left = false;
  /** All the output that was written so far. The machine sends the whole of it each time. */
  let written = "";
  let size = { columns: 80, rows: 24 };

  const output = () => {
    const { step } = account.get();
    return step?.kind === "terminal" ? step.output : null;
  };
  const isTyping = () => !left && output() !== null;
  const write = (data: string) => {
    if (data !== "") void account.type(data);
  };
  const take = () => {
    const all = output();
    if (all === null || emulator === null || all === written) return;
    const isMore = all.startsWith(written);
    emulator.write({
      data: isMore ? all.slice(written.length) : all,
      reset: !isMore,
      answer: true,
    });
    written = all;
  };
  const load = async () => {
    loading = true;
    const { createEmulator } = await import("../../ui/emulator/emulator.ts");
    const made = await createEmulator({
      ...size,
      capabilities: app.capabilities(),
      onReply: write,
    });
    if (closed) {
      made.close();
      return;
    }
    emulator = made;
    take();
    app.redraw("data");
  };

  return {
    take,
    isTyping,
    type: () => {
      left = false;
    },
    send: (event) => {
      if (event.type === "key" && leadsOut(app, event)) {
        left = true;
        app.redraw();
        return true;
      }
      if (event.type === "key") write(emulator?.key(event) ?? "");
      else if (event.type === "paste") write(emulator?.paste(event.text) ?? "");
      else return false;
      return true;
    },
    draw: (surface, active) => {
      const { width: columns, height: rows } = surface;
      if (app.isFree() && (size.columns !== columns || size.rows !== rows)) {
        size = { columns, rows };
        emulator?.resize(columns, rows);
        void account.resize(columns, rows);
      }
      if (emulator === null) {
        if (!loading)
          void load().catch((error: unknown) =>
            app.fail(
              `The sign-in program could not be shown: ${error instanceof Error ? error.message : String(error)}`,
            ),
          );
        surface.text(3, 1, "Loading", QUIET);
        return { above: 0, below: 0 };
      }
      emulator.setCapabilities(app.capabilities());
      const lines = emulator.lines();
      lines.slice(0, rows).forEach((line, y) => surface.line(y, line));
      const cursor = emulator.cursor();
      if (cursor && active && isTyping()) surface.cursor(cursor.x, cursor.y);
      surface.selectable({ x: 0, y: 0, width: columns, height: rows });
      return emulator.scrolled();
    },
    close: () => {
      closed = true;
      emulator?.close();
      emulator = null;
    },
  };
}
