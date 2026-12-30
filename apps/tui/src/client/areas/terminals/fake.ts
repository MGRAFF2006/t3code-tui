import { getTerminalLabel, nextTerminalId } from "@t3tools/shared/terminalLabels";
import type { Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result, ThreadRef } from "../../types.ts";
import type {
  OutputChunk,
  Terminal,
  TerminalArea,
  TerminalList,
  TerminalRow,
  TerminalState,
} from "./types.ts";

const PROMPT = "\x1b[32mmathis@homelab-dev\x1b[0m:\x1b[34m~/Projects/scoreboard\x1b[0m$ ";
const ANSWERS: Readonly<Record<string, string>> = {
  ls: "README.md  docs  public  src\r\n",
  "pnpm test":
    " \x1b[32m✓\x1b[0m src/timer/timer.test.ts (48 tests)\r\n\r\n Tests  \x1b[32m48 passed\x1b[0m\r\n",
};

interface FakeShell {
  readonly state: Source<TerminalState>;
  readonly listeners: Set<(chunk: OutputChunk) => void>;
  screen: string;
  typed: string;
}

export interface FakeTerminals extends TerminalArea {
  /** Lets a terminal print something. */
  readonly print: (ref: ThreadRef, id: string, data: string) => void;
  /** T3 ends the terminals of a thread that is archived or deleted. */
  readonly endAll: (ref: ThreadRef) => void;
}

/** Shells that echo, know `ls`, `pnpm test` and `exit`, and forget everything when they end. */
export function fakeTerminals(
  simulation: Simulation,
  first: ThreadRef,
  now: number,
): FakeTerminals {
  const shells = new Map<string, FakeShell>();
  const keyOf = (ref: ThreadRef, id: string) => `${ref.environmentId}:${ref.threadId}:${id}`;
  const list = createSignal<TerminalList>({ terminals: [] });
  const change = (ref: ThreadRef, id: string, patch: Partial<TerminalRow> | null) => {
    const others = list.get().terminals.filter((row) => row.id !== id || row.ref !== ref);
    const before = list.get().terminals.find((row) => row.id === id && row.ref === ref);
    list.set({
      terminals:
        patch === null
          ? others
          : [
              {
                ref,
                id,
                label: getTerminalLabel(id),
                folder: "/home/mathis/Projects/scoreboard",
                running: false,
                ended: false,
                updatedAt: now,
                ...before,
                ...patch,
              },
              ...others,
            ],
    });
  };
  const print = (shell: FakeShell, data: string) => {
    shell.screen += data;
    for (const listener of shell.listeners) listener({ data, reset: false, answer: true });
  };
  const shellOf = (ref: ThreadRef, id: string, size: TerminalState["size"]): FakeShell => {
    const known = shells.get(keyOf(ref, id));
    if (known) return known;
    const shell: FakeShell = {
      state: createSignal<TerminalState>({
        id,
        label: getTerminalLabel(id),
        folder: "/home/mathis/Projects/scoreboard",
        status: "running",
        problem: null,
        size,
      }),
      listeners: new Set(),
      screen: PROMPT,
      typed: "",
    };
    shells.set(keyOf(ref, id), shell);
    change(ref, id, {});
    return shell;
  };
  const end = (ref: ThreadRef, id: string, shell: FakeShell) => {
    shell.state.set({ ...shell.state.get(), status: "ended" });
    shells.delete(keyOf(ref, id));
    change(ref, id, null);
  };
  shellOf(first, "term-1", { columns: 80, rows: 24 }).screen +=
    "pnpm dev\r\nLocal: http://localhost:5173/\r\n";
  change(first, "term-1", { running: true, label: "pnpm dev" });

  return {
    terminals: { get: list.get, subscribe: list.subscribe },
    endAll: ({ environmentId, threadId }) => {
      for (const { ref, id } of list.get().terminals) {
        const shell = shells.get(keyOf(ref, id));
        if (shell && ref.environmentId === environmentId && ref.threadId === threadId)
          end(ref, id, shell);
      }
    },
    print: (ref, id, data) => {
      const shell = shells.get(keyOf(ref, id));
      if (shell) print(shell, data);
    },
    projectActions: ({ environmentId }) =>
      simulation.act("terminals.actions", environmentId, () => ({
        ok: true as const,
        actions: [
          { id: "test", name: "Test", command: "pnpm test" },
          { id: "dev", name: "Dev server", command: "pnpm dev" },
        ],
      })),
    endTerminal: (ref, id) =>
      simulation.act("terminals.end", ref.environmentId, () => {
        const shell = shells.get(keyOf(ref, id));
        if (shell) end(ref, id, shell);
        return { ok: true };
      }),
    terminal: (asked, wanted, size, action): Terminal => {
      const ref =
        list
          .get()
          .terminals.find(
            (row) =>
              row.ref.threadId === asked.threadId && row.ref.environmentId === asked.environmentId,
          )?.ref ?? asked;
      const id =
        wanted ??
        nextTerminalId(
          list
            .get()
            .terminals.filter((row) => row.ref === ref)
            .map((row) => row.id),
        );
      const shell = shellOf(ref, id, size);
      shell.state.set({ ...shell.state.get(), size });
      const mine = new Set<(chunk: OutputChunk) => void>();
      const write = (data: string) => {
        if (simulation.lost.has(ref.environmentId) || shell.state.get().status !== "running")
          return;
        for (const key of data) {
          if (key === "\x03") {
            shell.typed = "";
            print(shell, `^C\r\n${PROMPT}`);
          } else if (key === "\x7f") {
            if (shell.typed === "") continue;
            shell.typed = shell.typed.slice(0, -1);
            print(shell, "\b \b");
          } else if (key !== "\r") {
            shell.typed += key;
            print(shell, key);
          } else {
            const command = shell.typed.trim();
            shell.typed = "";
            print(shell, "\r\n");
            if (command === "exit") return end(ref, id, shell);
            const answer = ANSWERS[command];
            print(
              shell,
              `${answer ?? (command === "" ? "" : `${command}: command not found\r\n`)}${PROMPT}`,
            );
          }
        }
      };
      if (action) write(`${action.command}\r`);
      const ok: Result = { ok: true };
      return {
        get: shell.state.get,
        subscribe: shell.state.subscribe,
        output: (listener) => {
          for (const old of mine) shell.listeners.delete(old);
          mine.clear();
          mine.add(listener);
          shell.listeners.add(listener);
          listener({ data: shell.screen, reset: true, answer: false });
          return () => void shell.listeners.delete(listener);
        },
        write,
        reply: () => {},
        resize: (next) => shell.state.set({ ...shell.state.get(), size: next }),
        clear: () =>
          simulation.act("terminals.clear", ref.environmentId, () => {
            shell.screen = PROMPT;
            for (const listener of shell.listeners)
              listener({ data: PROMPT, reset: true, answer: false });
            return ok;
          }),
        end: () =>
          simulation.act("terminals.end", ref.environmentId, () => {
            end(ref, id, shell);
            return ok;
          }),
        close: () => {
          for (const listener of mine) shell.listeners.delete(listener);
        },
      };
    },
  };
}
