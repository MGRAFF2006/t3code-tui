/** Methods of something that is open in the worker, as the interface calls them. */
import type { Signal } from "../types.ts";
import type { Watch } from "./bridge.ts";

type Methods<T> = Exclude<keyof T, "get" | "subscribe" | "close">;

/** `asks` are answered, `tells` are not waited for. Together they have to name every method. */
export function forward<S, T extends Signal<S> & { close(): void }>(
  watch: Watch<S>,
  asks: ReadonlyArray<Methods<T>>,
  tells: ReadonlyArray<Methods<T>> = [],
): T {
  const call = (method: Methods<T>) =>
    [method, (...args: ReadonlyArray<unknown>) => watch.call(String(method), args)] as const;
  return {
    get: watch.get,
    subscribe: watch.subscribe,
    close: watch.close,
    ...Object.fromEntries(asks.map(call)),
    ...Object.fromEntries(
      tells
        .map(call)
        .map(([method, run]) => [method, (...args: ReadonlyArray<unknown>) => void run(...args)]),
    ),
  } as unknown as T;
}
