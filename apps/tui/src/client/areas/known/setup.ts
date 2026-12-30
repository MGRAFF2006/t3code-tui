/** One machine on its way to being connected: its steps, its question and its end, for the real client and the fake. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { createSignal } from "../../signal.ts";
import type { Setup, SetupFailure, SetupQuestion, SetupState, SetupStep } from "./types.ts";

export const SETUP_START: SetupState = {
  state: "running",
  steps: [],
  question: null,
  failure: null,
  environmentId: null,
};

export interface SetupRun {
  /** Says what is done now. The step before it worked. False: it was stopped. */
  readonly step: (way: SetupStep["way"], words: string) => boolean;
  /** False for a no, which also ends it. */
  readonly ask: (question: SetupQuestion) => Promise<boolean>;
  readonly done: (environmentId: EnvironmentId) => void;
  readonly fail: (failure: SetupFailure) => void;
  readonly running: () => boolean;
  readonly signal: AbortSignal;
}

const MISTAKE: SetupFailure = {
  kind: "other",
  text: "This did not work because of a mistake in this client.",
  addresses: [],
  older: null,
  left: ["by link"],
};

export function runSetup(run: (setup: SetupRun) => Promise<void>): Setup {
  const state = createSignal<SetupState>(SETUP_START);
  const stopped = new AbortController();
  let answered: ((yes: boolean) => void) | null = null;
  const running = () => state.get().state === "running" || state.get().state === "asks";
  const settled = (last: SetupStep["state"], reason: string | null = null) =>
    state
      .get()
      .steps.map((step) => (step.state === "running" ? { ...step, state: last, reason } : step));
  const cancel = () => {
    if (!running()) return;
    state.set({ ...state.get(), state: "cancelled", steps: settled("failed"), question: null });
    stopped.abort();
    answered?.(false);
    answered = null;
  };
  const fail = (failure: SetupFailure) => {
    if (running())
      state.set({
        ...state.get(),
        state: "failed",
        failure,
        steps: settled("failed", failure.text),
      });
  };
  const setup: SetupRun = {
    running,
    fail,
    signal: stopped.signal,
    step: (way, words) => {
      if (!running()) return false;
      const steps = [...settled("done"), { way, words, state: "running" as const, reason: null }];
      state.set({ ...state.get(), steps });
      return true;
    },
    ask: (question) =>
      new Promise((resolve) => {
        if (!running()) return resolve(false);
        answered = resolve;
        state.set({ ...state.get(), state: "asks", question, steps: settled("done") });
      }),
    done: (environmentId) => {
      if (running())
        state.set({ ...state.get(), state: "done", environmentId, steps: settled("done") });
    },
  };
  // Never inside the call that began it.
  queueMicrotask(() => void run(setup).catch(() => fail(MISTAKE)));
  return {
    get: state.get,
    subscribe: state.subscribe,
    answer: (yes) => {
      if (state.get().state !== "asks") return;
      if (!yes) return cancel();
      const resolve = answered;
      answered = null;
      state.set({ ...state.get(), state: "running", question: null });
      resolve?.(true);
    },
    cancel,
    close: cancel,
  };
}
