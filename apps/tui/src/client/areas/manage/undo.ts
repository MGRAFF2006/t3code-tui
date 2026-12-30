import {
  executeThreadUndo,
  type ThreadUndoPlan,
  type ThreadUndoStep,
} from "@t3tools/client-runtime/state/thread-undo";
import { done } from "../../errors.ts";
import type { Result, ThreadRef } from "../../types.ts";

/** Does one step of T3's plan to take something back. */
export type UndoSteps = (ref: ThreadRef, step: ThreadUndoStep) => Promise<Result>;

export const undoWith = async (
  steps: UndoSteps,
  ref: ThreadRef,
  plan: ReadonlyArray<ThreadUndoStep>,
): Promise<Result> =>
  plan.length === 0
    ? done
    : executeThreadUndo<Result>(
        plan as ThreadUndoPlan,
        (step) => steps(ref, step),
        ({ ok }) => ok,
      );
