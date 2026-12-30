import { calledBack } from "../origin.ts";
import type { Signal } from "./types.ts";

export interface Source<A> extends Signal<A> {
  /** Publishes only when the value is another object. */
  set(value: A): void;
}

export function createSignal<A>(initial: A): Source<A> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) return;
      value = next;
      // A listener that leaves and joins again while it is told would otherwise be told again, for ever.
      const present = [...listeners];
      calledBack(() => {
        for (const listener of present) if (listeners.has(listener)) listener();
      });
    },
    subscribe: (listener) => {
      // A wrapper of its own, so one function can subscribe twice and leave once.
      const own = () => listener();
      listeners.add(own);
      return () => void listeners.delete(own);
    },
  };
}

const sameValue = (left: unknown, right: unknown): boolean => {
  if (Object.is(left, right)) return true;
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null)
    return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) => sameValue(item, right[index]))
    );
  }
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) =>
      sameValue((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]),
    )
  );
};

/** `next`, or `previous` when they say the same. For small records; feeds keep their own identity. */
export function keep<A>(previous: A | undefined, next: A): A {
  return previous !== undefined && sameValue(previous, next) ? previous : next;
}

/** `next` with every element that says the same as one in `previous` replaced by that object. */
export function keepRows<A>(
  previous: ReadonlyArray<A>,
  next: ReadonlyArray<A>,
  key: (row: A) => string,
): ReadonlyArray<A> {
  const known = new Map(previous.map((row) => [key(row), row]));
  const rows = next.map((row) => keep(known.get(key(row)), row));
  return rows.length === previous.length && rows.every((row, index) => row === previous[index])
    ? previous
    : rows;
}
