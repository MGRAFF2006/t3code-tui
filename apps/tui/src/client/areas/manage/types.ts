/** Keeping order in the list of threads: archive, pins and places, groups, tags, titles. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Failure, Result, Signal, ThreadRef } from "../../types.ts";

export interface ThreadGroupMark {
  readonly id: string;
  readonly name: string;
  /** A name of T3's palette, such as "blue". null when nobody chose one. */
  readonly color: string | null;
}

/** Part of every `ThreadRow`. */
export interface ManagedRow {
  /** Whether `moveInList` can do something. A step goes over a whole group. */
  readonly moves: { readonly up: boolean; readonly down: boolean };
  /** T3 is writing a new title. */
  readonly titleRunning: boolean;
  /** Whether this thread may settle by itself, by the rules in the machine's settings. */
  readonly autoSettle: boolean;
  /** Members of a group stand next to each other in a section, as T3 orders them. */
  readonly group: ThreadGroupMark | null;
  /** Threads that `tagFilter` hides are not in the list at all. */
  readonly tags: ReadonlyArray<string>;
  /** The thread in the web app its machine serves. null while the machine's address is unknown. */
  readonly link: string | null;
}

export interface ArchivedThread {
  readonly ref: ThreadRef;
  readonly key: string;
  readonly title: string;
  readonly projectTitle: string;
  readonly hostLabel: string;
  readonly archivedAt: number;
  readonly branch: string | null;
}

export interface ArchivedThreads extends Signal<{
  readonly loading: boolean;
  readonly problem: string | null;
  /** Of all connected machines, last archived first. */
  readonly threads: ReadonlyArray<ArchivedThread>;
}> {
  close(): void;
}

export interface TagFilter {
  readonly on: boolean;
  /** Threads with one of these are hidden while the filter is on, on every client of the machine. */
  readonly hidden: ReadonlyArray<string>;
  /** Every tag in use on the machine, and those of the filter. */
  readonly known: ReadonlyArray<string>;
}

export interface ManageArea {
  /** Refused while the agent works. The thread leaves the list. */
  archiveThread(ref: ThreadRef): Promise<Result>;
  unarchiveThread(ref: ThreadRef): Promise<Result>;
  archivedThreads(): ArchivedThreads;
  /** For good, archived or not. Ask before. */
  deleteThread(ref: ThreadRef): Promise<Result>;
  /** Pinning brings a snoozed or settled thread back. */
  pin(ref: ThreadRef, pinned: boolean): Promise<Result>;
  /** Takes the last `pin` of this client back exactly: the old place, the snooze, the settling. */
  undoPin(ref: ThreadRef): Promise<Result>;
  /** Within its section. `top` and `bottom` are those of the section. */
  moveInList(ref: ThreadRef, to: "up" | "down" | "top" | "bottom"): Promise<Result>;
  /** Comes back when the new title is there, which takes seconds. */
  regenerateTitle(ref: ThreadRef): Promise<{ readonly ok: true; readonly title: string } | Failure>;
  autoSettle(ref: ThreadRef, on: boolean): Promise<Result>;
  /**
   * An `id` joins a group that is there, a `name` begins one, null leaves. Threads of several machines can be in one
   * group. Stops at the first thread that fails; those before it stay changed.
   */
  setGroup(
    refs: ReadonlyArray<ThreadRef>,
    group: { readonly id: string } | { readonly name: string } | null,
  ): Promise<{ readonly ok: true; readonly id: string | null } | Failure>;
  /** For every member on every connected machine. */
  renameGroup(id: string, name: string): Promise<Result>;
  /** The whole set. */
  setTags(ref: ThreadRef, tags: ReadonlyArray<string>): Promise<Result>;
  tagFilter(environmentId: EnvironmentId): Signal<TagFilter>;
  setTagFilter(
    environmentId: EnvironmentId,
    change: { readonly on?: boolean; readonly hidden?: ReadonlyArray<string> },
  ): Promise<Result>;
}
