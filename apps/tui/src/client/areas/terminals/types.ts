import type { Place } from "../../place.ts";
import type { Failure, Result, Signal, ThreadRef } from "../../types.ts";

/** A shell that T3 keeps on a machine, whether someone looks at it or not. */
export interface TerminalRow {
  readonly ref: ThreadRef;
  /** Unique within its thread. */
  readonly id: string;
  /** "Terminal 1", or the command that runs in it. */
  readonly label: string;
  readonly folder: string;
  /** A command runs in it, not only the shell. */
  readonly running: boolean;
  readonly ended: boolean;
  readonly updatedAt: number;
}

export interface TerminalState {
  readonly id: string;
  readonly label: string;
  readonly folder: string | null;
  readonly status: "connecting" | "running" | "ended" | "failed";
  readonly problem: string | null;
  /**
   * The size the shell really has. Everyone who looks at a terminal shares it, so it can differ from what was asked for.
   */
  readonly size: TerminalSize | null;
}

export interface TerminalSize {
  readonly columns: number;
  readonly rows: number;
}

export interface OutputChunk {
  /** Bytes for a terminal emulator, as text. Escape sequences are never cut at the start. */
  readonly data: string;
  /** Start again with an empty screen; `data` is everything there is, up to 512 kB of scrollback. */
  readonly reset: boolean;
  /**
   * Questions of the program in here still wait for a `reply`. False for output that was shown before, where a second
   * answer would end up as typed text.
   */
  readonly answer: boolean;
}

export interface Terminal extends Signal<TerminalState> {
  /**
   * Starts with a `reset` chunk that holds what is there. The next chunk comes when the listener is done with the last
   * one; whoever cannot keep up with a flood gets a new `reset` instead of all of it. One listener at a time.
   */
  output(listener: (chunk: OutputChunk) => void): () => void;
  /** Keys and pasted text, in order. Ctrl+C and Ctrl+D overtake a paste that is still on its way. */
  write(data: string): void;
  /** What the emulator answers to a question of the program, such as a cursor report. */
  reply(data: string): void;
  resize(size: TerminalSize): void;
  /** Empties screen and scrollback for everyone who looks at it. */
  clear(): Promise<Result>;
  /** Ends the shell and everything in it. */
  end(): Promise<Result>;
  /** Stops looking. The shell goes on. */
  close(): void;
}

export interface TerminalList {
  /** In every thread and on every machine, the newest first. */
  readonly terminals: ReadonlyArray<TerminalRow>;
}

/** A command the project offers by name, such as "Test". */
export interface ProjectAction {
  readonly id: string;
  readonly name: string;
  readonly command: string;
}

/** How a new shell begins. One that is there already stays as it is. */
export interface ShellStart {
  /** Its program, by name or path. null: the usual one of the machine, which also stands in for one that is missing. */
  readonly shell: string | null;
  /** `thread`: where the thread works, such as its worktree. `project`: the folder of the project. */
  readonly folder: "thread" | "project";
}

export interface TerminalArea {
  readonly terminals: Signal<TerminalList>;
  /**
   * Looks at a shell of the thread, or starts one: `id` null means a new one. It ends when the shell exits. `action` runs
   * a project's action in it.
   */
  terminal(
    ref: ThreadRef,
    id: string | null,
    size: TerminalSize,
    action?: ProjectAction,
    begins?: ShellStart,
  ): Terminal;
  /** Ends one that is not open here, with everything in it. */
  endTerminal(ref: ThreadRef, id: string): Promise<Result>;
  projectActions(
    place: Place,
  ): Promise<{ readonly ok: true; readonly actions: ReadonlyArray<ProjectAction> } | Failure>;
}
