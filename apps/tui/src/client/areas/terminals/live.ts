/** Shells on T3's machines. client-runtime owns their life; this only hands output on at the reader's pace. */
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  EMPTY_TERMINAL_BUFFER_STATE,
  INITIAL_TERMINAL_OUTPUT_CURSOR,
  readTerminalOutputUpdate,
  type TerminalBufferState,
} from "@t3tools/client-runtime/state/terminal";
import type { TerminalAttachInput, TerminalSummary } from "@t3tools/contracts/terminal";
import {
  projectScriptRuntimeEnv,
  projectScriptTerminalInput,
  resolveProjectScripts,
} from "@t3tools/shared/projectScripts";
import { getTerminalLabel } from "@t3tools/shared/terminalLabels";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { type Asker, ask } from "../../ask.ts";
import { done, errorSentence, failure } from "../../errors.ts";
import { folderOf, NO_FOLDER } from "../../place.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Signal, ThreadRef } from "../../types.ts";
import type {
  OutputChunk,
  Terminal,
  TerminalArea,
  TerminalList,
  TerminalRow,
  TerminalState,
} from "./types.ts";
import { createWriter } from "./writer.ts";

const NO_ROWS: ReadonlyArray<TerminalSummary> = [];

/** A terminal in the worker: the interface asks for output when it is done with the last piece. */
export type LiveTerminal = Omit<Terminal, "output"> & {
  readonly pull: {
    /** Something may be new. */
    readonly subscribe: (listener: () => void) => () => void;
    readonly next: () => OutputChunk | null;
    /** The next piece holds everything again. */
    readonly restart: () => void;
  };
};

export type LiveTerminals = Omit<TerminalArea, "terminal"> & {
  terminal(...args: [...Parameters<TerminalArea["terminal"]>]): LiveTerminal;
  readonly closeList: () => void;
};

export function createTerminals(services: Asker): LiveTerminals {
  const { atoms, registry, hostLabel } = services;

  const listAtom = Atom.make((get): ReadonlyArray<TerminalRow> =>
    [...enabledEnvironmentIds(get(atoms.catalog.catalogValueAtom))]
      .filter((id) => get(atoms.presentations.connectionPhaseAtom(id)) === "connected")
      .flatMap((environmentId) =>
        AsyncResult.getOrElse(
          get(atoms.terminals.metadata({ environmentId, input: null })),
          () => NO_ROWS,
        ).map((row): TerminalRow => ({
          ref: { environmentId, threadId: row.threadId as TerminalRow["ref"]["threadId"] },
          id: row.terminalId,
          label: row.label || getTerminalLabel(row.terminalId),
          folder: row.cwd,
          running: row.hasRunningSubprocess,
          ended: row.status === "exited" || row.status === "error",
          updatedAt: Date.parse(row.updatedAt),
        })),
      )
      .toSorted((left, right) => right.updatedAt - left.updatedAt),
  );
  const list = createSignal<TerminalList>({ terminals: [] });
  const closeList = registry.subscribe(
    listAtom,
    (rows) => {
      const terminals = keepRows(
        list.get().terminals,
        rows,
        ({ ref, id }) => `${ref.environmentId}:${ref.threadId}:${id}`,
      );
      if (terminals !== list.get().terminals) list.set({ terminals });
    },
    { immediate: true },
  );
  const terminals: Signal<TerminalList> = { get: list.get, subscribe: list.subscribe };

  const endOf = async ({ environmentId, threadId }: ThreadRef, terminalId: string) => {
    const result = await ask(
      services,
      atoms.terminals.close,
      environmentId,
      { threadId, terminalId, deleteHistory: true },
      "This terminal could not be ended.",
    );
    return result.ok ? done : result;
  };

  return {
    terminals,
    closeList,
    endTerminal: endOf,
    projectActions: async (place) => {
      const folder = folderOf(services, place);
      if (folder === null) return failure(NO_FOLDER);
      const { environmentId, projectId } = folder;
      const project = registry.get(atoms.projects.projectAtom({ environmentId, projectId }));
      const settings = registry.get(atoms.server.configValueAtom(environmentId))?.settings;
      if (!project || !settings) return failure(`${hostLabel(environmentId)} is still loading.`);
      return {
        ok: true,
        actions: resolveProjectScripts(settings, project).map(({ id, name, command }) => ({
          id,
          name,
          command,
        })),
      };
    },
    terminal: (ref, wantedId, size, action, begins): LiveTerminal => {
      const { environmentId, threadId } = ref;
      // The interface chooses the id of a new one, so that it is the same after the worker started again.
      const terminalId = wantedId ?? "term-1";
      const target = { threadId, terminalId };
      const folder = folderOf(services, ref);
      const input: TerminalAttachInput = {
        ...target,
        ...(folder === null
          ? {}
          : {
              // A script belongs to the checkout of the thread, wherever other shells begin.
              cwd: begins?.folder === "project" && !action ? folder.projectRoot : folder.cwd,
              worktreePath: folder.worktree,
            }),
        cols: size.columns,
        rows: size.rows,
        // Only attaching: `terminal.open` would end a shell that began with something else.
        ...((action && folder) || begins?.shell
          ? {
              env: {
                ...(begins?.shell && { T3CODE_TERMINAL_SHELL: begins.shell }),
                ...(action &&
                  folder &&
                  projectScriptRuntimeEnv({
                    project: { cwd: folder.projectRoot },
                    worktreePath: folder.worktree,
                  })),
              },
            }
          : {}),
        ...(action && folder ? { restartIfNotRunning: true } : {}),
      };
      let ended = false;
      let closed = false;
      const changed = new Set<() => void>();
      const session = atoms.terminals.createSession({
        target: { environmentId, threadId, terminalId },
        gridSize: { cols: size.columns, rows: size.rows },
        ...(action ? { initialInput: projectScriptTerminalInput(action.command) } : {}),
        canOperate: () => !closed,
        onExit: () => {
          ended = true;
          show();
        },
      });
      // The size comes from a screen that is there; an action waits for a measured one.
      session.reportGridSize({ cols: size.columns, rows: size.rows });
      const attachAtom = atoms.terminals.attach({ environmentId, input });
      const buffer = (): TerminalBufferState =>
        AsyncResult.getOrElse(registry.get(attachAtom), () => EMPTY_TERMINAL_BUFFER_STATE);

      const read = (): TerminalState => {
        const result = registry.get(attachAtom);
        const { status, error, grid, version } = buffer();
        const row = list
          .get()
          .terminals.find(
            (entry) =>
              entry.id === terminalId &&
              entry.ref.threadId === threadId &&
              entry.ref.environmentId === environmentId,
          );
        const problem =
          folder === null
            ? NO_FOLDER
            : result._tag === "Failure"
              ? errorSentence(
                  Cause.squash(result.cause),
                  hostLabel(environmentId),
                  "This terminal could not be opened.",
                )
              : error;
        return {
          id: terminalId,
          label: row?.label ?? action?.name ?? getTerminalLabel(terminalId),
          folder: row?.folder ?? folder?.cwd ?? null,
          status:
            problem !== null
              ? "failed"
              : ended
                ? "ended"
                : status === "running"
                  ? "running"
                  : version > 0 && (status === "exited" || status === "closed")
                    ? "ended"
                    : "connecting",
          problem,
          size: grid && { columns: grid.cols, rows: grid.rows },
        };
      };
      const state = createSignal(read());
      const show = () => {
        if (!closed) state.set(keep(state.get(), read()));
      };
      const stops = [
        registry.subscribe(attachAtom, () => {
          show();
          for (const listener of changed) listener();
        }),
        list.subscribe(show),
        ...(folder === null ? [] : [registry.mount(session.driver({ kind: "attached", input }))]),
      ];
      show();

      let cursor = INITIAL_TERMINAL_OUTPUT_CURSOR;
      let shownBefore = false;
      const send = async (
        write: Parameters<Parameters<typeof createWriter>[0]>[0] & {
          readonly reply?: boolean;
        },
      ) => {
        const sent = await runAtomCommand(
          registry,
          atoms.terminals.write,
          { environmentId, input: { ...target, ...write } },
          { reportFailure: false },
        );
        return sent._tag === "Success";
      };
      return {
        get: state.get,
        subscribe: state.subscribe,
        pull: {
          subscribe: (listener) => {
            changed.add(listener);
            return () => void changed.delete(listener);
          },
          restart: () => {
            shownBefore = cursor !== INITIAL_TERMINAL_OUTPUT_CURSOR;
            cursor = INITIAL_TERMINAL_OUTPUT_CURSOR;
            for (const listener of changed) listener();
          },
          next: () => {
            const { output, version } = buffer();
            if (version === 0) return null;
            const starting = cursor === INITIAL_TERMINAL_OUTPUT_CURSOR;
            const update = readTerminalOutputUpdate(output, cursor);
            cursor = update.cursor;
            return update.type === "none"
              ? null
              : {
                  data: update.data,
                  reset: update.type === "reset",
                  answer: !(starting && shownBefore),
                };
          },
        },
        write: createWriter(send),
        reply: (data) => void send({ data, reply: true }),
        resize: ({ columns, rows }) => session.reportGridSize({ cols: columns, rows }),
        clear: async () => {
          const result = await ask(
            services,
            atoms.terminals.clear,
            environmentId,
            target,
            "This terminal could not be cleared.",
          );
          return result.ok ? done : result;
        },
        end: async () => {
          const result = await endOf(ref, terminalId);
          if (!result.ok) return result;
          ended = true;
          show();
          return done;
        },
        close: () => {
          closed = true;
          for (const stop of stops) stop();
        },
      };
    },
  };
}
