/**
 * The interface's side of the worker: starts it, asks it things and shows what it sends. When it dies, everything that
 * is open is opened again in a new one, once. What the person typed never was in it.
 */
// oxlint-disable effecttsgo/global-timers -- runs before the Effect runtime exists
import * as NodeWorkerThreads from "node:worker_threads";
import { createSignal, type Source } from "../signal.ts";
import type { OutputChunk } from "../areas/terminals/types.ts";
import type { Failure, ModelChoice, Signal } from "../types.ts";
import { applyChange } from "./changes.ts";
import type { FromWorker, ToWorker, Watched, WatchedName, WorkerInput } from "./protocol.ts";

/** Set by `scripts/build`: a compiled program has its worker under another name. */
declare const TUI_WORKER: string | undefined;

/** A worker that ran this long is started again, however often it happened before. */
const HEALTHY_MS = 10 * 60_000;
const CLOSE_MS = 1_000;
const AGAIN =
  "The part of this client that talks to T3 stopped and starts again. What you typed is safe.";
const STOPPED =
  "The part of this client that talks to T3 stopped twice. What you typed is safe. Quit and start again.";
const BROKEN: Failure = {
  ok: false,
  message: "This did not work because of a mistake in this client. Check whether it went through.",
};
const UNKNOWN: Failure = {
  ok: false,
  message:
    "The part of this client that talks to T3 stopped on the way. Check whether this went through.",
};

export interface Watch<S> extends Signal<S> {
  readonly models: Signal<ReadonlyArray<ModelChoice>>;
  call<A>(method: string, args: ReadonlyArray<unknown>, lost?: Lost<A>): Promise<A>;
  /** What to ask of a new worker from now on. */
  again(args: ReadonlyArray<unknown>): void;
  /** The output of a terminal. A new listener takes the place of the last one. */
  listen(listener: (chunk: OutputChunk) => void): () => void;
  close(): void;
}

/** What a call answers when the worker dies before it does. `id` is the message the call sends, if any. */
export interface Lost<A> {
  readonly id?: string;
  readonly stored?: A;
  readonly otherwise?: A;
}

export interface Bridge {
  readonly watch: <Name extends WatchedName, S extends object>(
    name: Name,
    args: Watched[Name],
    initial: S,
    /** What to ask of a new worker, when that differs because the first one did something once. */
    again?: Watched[Name],
  ) => Watch<S>;
  readonly call: <A>(method: string, args: ReadonlyArray<unknown>, lost?: Lost<A>) => Promise<A>;
  /** One sentence while the worker is gone or was just started again. */
  readonly problem: Source<string | null>;
  readonly close: () => Promise<void>;
}

interface OpenWatch {
  readonly name: WatchedName;
  args: ReadonlyArray<unknown>;
  readonly state: Source<object>;
  readonly models: Source<ReadonlyArray<ModelChoice>>;
  listener: ((chunk: OutputChunk) => void) | null;
}
interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly lost: Lost<unknown>;
  stored: boolean;
}

export interface Port {
  readonly post: (message: ToWorker) => void;
  readonly stop: () => void;
}

/** Starts the worker. `gone` is called once, however it ends. */
export type StartWorker = (
  input: WorkerInput,
  receive: (message: FromWorker) => void,
  gone: (cause: unknown) => void,
) => Port;

export const startWorker: StartWorker = (input, receive, gone) => {
  const file = typeof TUI_WORKER === "undefined" ? "./worker.ts" : TUI_WORKER;
  // Its output would land in the middle of the screen, so it goes nowhere.
  const worker = new NodeWorkerThreads.Worker(new URL(file, import.meta.url), {
    workerData: input,
    stdout: true,
    stderr: true,
  });
  let cause: unknown = null;
  worker.on("message", receive);
  worker.on("error", (error) => {
    cause = error;
  });
  worker.on("exit", () => gone(cause));
  return {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a thread has no origin
    post: (message) => worker.postMessage(message),
    stop: () => void worker.terminate(),
  };
};

export function createBridge(options: {
  readonly input: () => WorkerInput;
  readonly onStored: (draft: { readonly key: string; readonly text: string }) => void;
  readonly onGone?: (cause: unknown) => void;
  readonly start?: StartWorker;
}): Bridge {
  const problem = createSignal<string | null>(null);
  const watches = new Map<number, OpenWatch>();
  const pending = new Map<number, Pending>();
  let next = 0;
  let closed = false;
  let port: Port | null = null;
  let startedAt = 0;
  let restarted = false;

  const receive = (message: FromWorker) => {
    switch (message.type) {
      case "state": {
        const watch = watches.get(message.watch);
        watch?.state.set(applyChange(watch.state.get(), message.change));
        return;
      }
      case "output": {
        watches.get(message.watch)?.listener?.(message.chunk);
        return port?.post({ type: "drained", watch: message.watch });
      }
      case "models":
        return watches.get(message.watch)?.models.set(message.models);
      case "stored": {
        for (const call of pending.values()) if (call.lost.id === message.id) call.stored = true;
        if (message.draft) options.onStored(message.draft);
        return;
      }
      case "failed": {
        const call = pending.get(message.call);
        pending.delete(message.call);
        return call?.resolve("otherwise" in call.lost ? call.lost.otherwise : BROKEN);
      }
      case "answer": {
        const call = pending.get(message.call);
        pending.delete(message.call);
        call?.resolve(message.value);
      }
    }
  };

  const start = () => {
    startedAt = performance.now();
    let current = true;
    port = (options.start ?? startWorker)(
      options.input(),
      (message) => {
        if (current) receive(message);
      },
      (cause) => {
        if (!current) return;
        current = false;
        if (!closed) options.onGone?.(cause);
        gone();
      },
    );
    for (const [watch, { name, args, listener }] of watches) {
      port.post({ type: "watch", watch, name, args });
      if (listener !== null) port.post({ type: "listen", watch });
    }
  };

  const gone = () => {
    port = null;
    for (const [id, { resolve, lost, stored }] of pending) {
      pending.delete(id);
      resolve(stored ? lost.stored : "otherwise" in lost ? lost.otherwise : UNKNOWN);
    }
    if (closed) return;
    // What is on the screen stays, but nobody keeps it up to date now.
    const shown = [...watches.values()];
    for (const { state } of shown)
      if ("freshness" in state.get()) state.set({ ...state.get(), freshness: "cached" });
    if (restarted && performance.now() - startedAt < HEALTHY_MS) return problem.set(STOPPED);
    restarted = true;
    problem.set(AGAIN);
    start();
  };

  const call = <A>(
    watch: number | null,
    method: string,
    args: ReadonlyArray<unknown>,
    lost: Lost<A> = {},
  ) =>
    new Promise<A>((resolve) => {
      if (port === null)
        return resolve(
          "otherwise" in lost ? lost.otherwise! : ({ ok: false, message: STOPPED } as A),
        );
      next += 1;
      pending.set(next, { resolve: resolve as Pending["resolve"], lost, stored: false });
      port.post({ type: "call", call: next, watch, method, args });
    });

  start();
  return {
    problem,
    call: (method, args, lost) => call(null, method, args, lost),
    watch: <Name extends WatchedName, S extends object>(
      name: Name,
      args: Watched[Name],
      initial: S,
      again: Watched[Name] = args,
    ): Watch<S> => {
      next += 1;
      const watch = next;
      const state = createSignal(initial);
      const models = createSignal<ReadonlyArray<ModelChoice>>([]);
      watches.set(watch, {
        name,
        args: again,
        state: state as unknown as Source<object>,
        models,
        listener: null,
      });
      port?.post({ type: "watch", watch, name, args });
      return {
        get: state.get,
        subscribe: state.subscribe,
        models,
        call: (method, input, lost) => call(watch, method, input, lost),
        again: (next) => {
          const open = watches.get(watch);
          if (open !== undefined) open.args = next;
        },
        listen: (listener) => {
          const open = watches.get(watch);
          if (open === undefined) return () => {};
          open.listener = listener;
          port?.post({ type: "listen", watch });
          return () => {
            if (open.listener === listener) open.listener = null;
          };
        },
        close: () => {
          if (watches.delete(watch)) port?.post({ type: "unwatch", watch });
        },
      };
    },
    close: async () => {
      if (closed) return;
      closed = true;
      const leaving = port;
      if (leaving === null) return;
      let limit: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        call(null, "close", []),
        new Promise((resolve) => {
          limit = setTimeout(resolve, CLOSE_MS);
        }),
      ]);
      clearTimeout(limit);
      leaving.stop();
    },
  };
}
