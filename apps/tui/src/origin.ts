/**
 * Which key or click began what runs now. Only `await` carries it on. What is called back, by a signal, a timer or a
 * frame, was set up once and comes when it comes, so it belongs to no key.
 */
import * as NodeAsyncHooks from "node:async_hooks";

export interface Work {
  isHere: () => boolean;
}
/** `anyway`: somebody has decided that it comes whatever the person does. */
export type Origin = Work | "callback" | "anyway";

const storage = new NodeAsyncHooks.AsyncLocalStorage<Origin>();
/** undefined: nobody said. That is a mistake, because every way into the program says it. */
export const origin = (): Origin | undefined => storage.getStore();
export const runAs = <A>(from: Origin, run: () => A): A => storage.run(from, run);
export const calledBack = <A>(run: () => A): A => storage.run("callback", run);
/** For what waits by a signal or a timer and is the answer to the key that asked for it. */
export const asAnswer = (run: () => void): (() => void) => {
  const from = origin();
  return () => (from === undefined ? run() : runAs(from, run));
};
