/**
 * The order of the open threads, as in T3's own apps with their Working section, which is on there from the start: who
 * began or came back from working last stands first, and a move by hand holds until then. Without it T3 sorts by age.
 */
import {
  createInboxReturnTracker,
  inboxActiveOrder,
} from "@t3tools/client-runtime/state/thread-inbox";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  activeSortKeys,
  resolveThreadActivityTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";
import * as Atom from "effect/reactivity/Atom";

/** One for the whole program: it remembers what was seen to stop working. */
const tracker = createInboxReturnTracker();
let returnedAt: ReturnType<typeof tracker.observe>["returnedAt"] = () => undefined;

/** Changes when a thread that just stopped working has not gone on after a moment. */
export const returnedAtom = Atom.make((get) => {
  get.addFinalizer(tracker.subscribe(() => get.setSelf(tracker.getSnapshot())));
  return tracker.getSnapshot();
});

/** What `partitionThreadList` needs for it. The part "Working" is made by the list itself, which can also do without. */
export function observeReturns(threads: ReadonlyArray<EnvironmentThreadShell>) {
  ({ returnedAt } = tracker.observe(threads));
  return { workingShelfEnabled: true, isWorking: () => false, inboxReturnAt: returnedAt };
}

/** A thread that came back with a question changed then, though its turn began earlier. */
export const changedAt = (thread: EnvironmentThreadShell): number =>
  Math.max(Date.parse(resolveThreadActivityTimestamp(thread) ?? "") || 0, returnedAt(thread) ?? 0);

const placed = new WeakMap<EnvironmentThreadShell, EnvironmentThreadShell>();
/** The threads with their place in this order as if it was given by hand, for T3's code that plans a move. */
export function withPlaces(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<EnvironmentThreadShell> {
  const keys = activeSortKeys(threads, inboxActiveOrder(returnedAt));
  return threads.map((thread) => {
    const activeOrderKey = keys.get(thread)!;
    const known = placed.get(thread);
    if (known?.activeOrderKey === activeOrderKey) return known;
    const made = { ...thread, activeOrderKey };
    placed.set(thread, made);
    return made;
  });
}
