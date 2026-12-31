/** Keeping order in the list of threads, with T3's own rules for places, groups and tags. */
// oxlint-disable effecttsgo/global-date, effecttsgo/global-timers, effecttsgo/crypto-random-uuid -- the edge between atoms and the interface
import {
  createArchivedThreadSnapshotsAtomFamily,
  makeArchivedThreadsEnvironmentKey,
} from "@t3tools/client-runtime/state/threads";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { threadGroupName } from "@t3tools/client-runtime/state/thread-groups";
import { getThreadListOrderedSection } from "@t3tools/client-runtime/state/thread-list";
import {
  createThreadMovePlanner,
  type ThreadMoveDestination,
} from "@t3tools/client-runtime/state/thread-order";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { planThreadUndo, type ThreadUndoStep } from "@t3tools/client-runtime/state/thread-undo";
import { CommandId, type EnvironmentId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Atom from "effect/reactivity/Atom";
import { act, type Asker } from "../../ask.ts";
import { commandResult, done, failure } from "../../errors.ts";
import { withPlaces } from "../../list-order.ts";
import { createSignal, keep, keepRows } from "../../signal.ts";
import type { Result, ThreadRef } from "../../types.ts";
import { createGroups, type GroupArea } from "./groups.ts";
import { type UndoSteps, undoWith } from "./undo.ts";
import type { ArchivedThread, ArchivedThreads, ManageArea, TagFilter } from "./types.ts";

const GONE = "This thread is not in the list any more.";
const ARRIVAL_MS = 3_000;
const QUIET = { reportFailure: false } as const;
const sorted = (tags: Iterable<string>) =>
  [...new Set(tags)].toSorted((a, b) => a.localeCompare(b));

export function createManage(
  services: Asker,
  steps: UndoSteps,
  groups = createGroups(services),
): ManageArea & GroupArea {
  const { atoms, registry, hostLabel } = services;
  const { commands, threadShells } = atoms;
  const archive = createArchivedThreadSnapshotsAtomFamily({
    getSnapshotAtom: (environmentId) =>
      atoms.orchestration.archivedShellSnapshot({ environmentId, input: {} }),
    hiddenThreadTagsAtom: atoms.server.hiddenThreadTagsAtom,
    hiddenThreadKeysAtom: threadShells.hiddenThreadKeysAtom,
    liveThreadRefsAtom: threadShells.threadRefsAtom,
    anyEnvironmentHidingAtom: threadShells.anyEnvironmentHidingAtom,
    labelPrefix: "tui:archive",
  });
  const connectedIds = (get: { <A>(atom: Atom.Atom<A>): A }) =>
    [...enabledEnvironmentIds(get(atoms.catalog.catalogValueAtom))].filter(
      (id) => get(atoms.presentations.connectionPhaseAtom(id)) === "connected",
    );
  const shellOf = (ref: ThreadRef) => registry.get(threadShells.threadShellAtom(ref));
  const keyOf = ({ environmentId, threadId }: ThreadRef) => `${environmentId}:${threadId}`;

  const run = async <Input extends { readonly threadId: ThreadId }, A, E>(
    command: Parameters<
      typeof runAtomCommand<{ readonly environmentId: EnvironmentId; readonly input: Input }, A, E>
    >[1],
    { environmentId, threadId }: ThreadRef,
    input: Omit<Input, "threadId">,
    fallback: string,
  ): Promise<Result> =>
    commandResult(
      await runAtomCommand(
        registry,
        command,
        { environmentId, input: { ...input, threadId } as unknown as Input },
        QUIET,
      ),
      hostLabel(environmentId),
      fallback,
    );

  const undoPins = new Map<string, () => Promise<Result>>();
  /** The new places come with the list a moment after T3's answer, and the next move has to start from them. */
  const arrived = (ref: ThreadRef, section: "pinned" | "active", orderKey: string) =>
    new Promise<void>((resolve) => {
      const isThere = () => {
        const thread = shellOf(ref);
        return (section === "pinned" ? thread?.pinOrderKey : thread?.activeOrderKey) === orderKey;
      };
      const finish = () => {
        clearTimeout(limit);
        stop();
        resolve();
      };
      const limit = setTimeout(finish, ARRIVAL_MS);
      const stop = registry.subscribe(threadShells.threadShellAtom(ref), () => {
        if (isThere()) queueMicrotask(finish);
      });
      if (isThere()) finish();
    });
  let moving: Promise<unknown> = Promise.resolve();
  /** One after the other, also when a key is held down. */
  const move = (...input: Parameters<typeof moveNow>): Promise<Result> => {
    const next = moving.then(() => moveNow(...input));
    moving = next.catch(() => {});
    return next;
  };
  const moveNow = async (
    ref: ThreadRef,
    destination: ThreadMoveDestination,
    /** The list to find the place in, when it is not the one on the screen. */
    among: (
      rows: ReadonlyArray<EnvironmentThreadShell>,
    ) => ReadonlyArray<EnvironmentThreadShell> = (rows) => rows,
  ): Promise<Result> => {
    const thread = shellOf(ref);
    if (thread === null) return failure(GONE);
    const now = new Date().toISOString();
    const section = thread.pinnedAt != null ? "pinned" : "active";
    const threads = withPlaces(registry.get(threadShells.navigationThreadShellsAtom));
    const ordered = getThreadListOrderedSection({ threads, section, now });
    const assignments = createThreadMovePlanner({
      allThreads: threads,
      ordered: among(ordered),
      section,
      reorderableEnvironmentIds: new Set(connectedIds((atom) => registry.get(atom))),
    })(keyOf(ref), destination);
    if (assignments === null) return failure("The thread cannot go there.");
    const refs = new Map(
      threads.map(({ environmentId, id }) => [
        `${environmentId}:${id}`,
        { environmentId, threadId: id },
      ]),
    );
    const command = section === "pinned" ? commands.reorderPin : commands.reorderActive;
    for (const { id, orderKey } of assignments) {
      const target = refs.get(id);
      if (!target) continue;
      const moved = await run(command, target, { orderKey }, "The thread could not be moved.");
      if (!moved.ok) return moved;
      await arrived(target, section, orderKey);
    }
    return done;
  };

  const { putInGroup, membersOf } = groups;

  const moveTo: ManageArea["moveInList"] = (ref, to) => {
    const section = shellOf(ref)?.pinnedAt != null ? "pinned" : "active";
    return move(
      ref,
      to === "up" || to === "down"
        ? to
        : { targetId: null, section, placement: to === "top" ? "before" : "after" },
    );
  };

  const tagFilterAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get): TagFilter => {
      const settings = get(atoms.server.settingsValueAtom(environmentId));
      const hidden = settings?.hiddenThreadTags ?? [];
      const used = get(threadShells.environmentThreadsAtom(environmentId)).flatMap(
        ({ tags }) => tags ?? [],
      );
      return {
        on: settings?.hideTaggedThreads === true,
        hidden,
        known: sorted([...used, ...hidden]),
      };
    }),
  );
  const tagFilters = new Map<EnvironmentId, ReturnType<ManageArea["tagFilter"]>>();

  return {
    archiveThread: async (ref) => {
      const thread = shellOf(ref);
      if (thread === null) return failure(GONE);
      // T3 would stop the agent without a word.
      if (threadRuntimeIsActive(thread.runtime))
        return failure("The agent is working. Stop it first.");
      return run(commands.archive, ref, {}, "The thread could not be archived.");
    },
    unarchiveThread: (ref) =>
      run(commands.unarchive, ref, {}, "The thread could not be brought back."),
    deleteThread: (ref) => run(commands.delete, ref, {}, "The thread could not be deleted."),
    archivedThreads: (): ArchivedThreads => {
      const viewAtom = Atom.make((get) => {
        const { snapshots, error, isLoading } = get(
          archive(makeArchivedThreadsEnvironmentKey(connectedIds(get))),
        );
        return {
          loading: isLoading && snapshots.length === 0,
          problem: error === null ? null : "The archive could not be read.",
          threads: snapshots
            .flatMap(({ environmentId, snapshot }) => {
              const titles = new Map(snapshot.projects.map(({ id, title }) => [id, title]));
              return snapshot.threads.map((thread): ArchivedThread => ({
                ref: { environmentId, threadId: thread.id },
                key: `${environmentId}:${thread.id}`,
                title: thread.title,
                projectTitle:
                  titles.get(thread.projectId) ??
                  get(atoms.projects.projectAtom({ environmentId, projectId: thread.projectId }))
                    ?.title ??
                  "",
                hostLabel: hostLabel(environmentId),
                archivedAt:
                  thread.archivedAt === null ? 0 : DateTime.toEpochMillis(thread.archivedAt),
                branch: thread.branch,
              }));
            })
            .toSorted((left, right) => right.archivedAt - left.archivedAt),
        };
      });
      const state = createSignal<ReturnType<ArchivedThreads["get"]>>(registry.get(viewAtom));
      const stop = registry.subscribe(viewAtom, (next) =>
        queueMicrotask(() => {
          const before = state.get();
          state.set(
            keep(before, {
              ...next,
              threads: keepRows(before.threads, next.threads, ({ key }) => key),
            }),
          );
        }),
      );
      return { get: state.get, subscribe: state.subscribe, close: stop };
    },
    pin: async (ref, pinned) => {
      const thread = shellOf(ref);
      if (thread === null) return failure(GONE);
      const result = pinned
        ? await run(commands.pin, ref, {}, "The thread could not be pinned.")
        : await run(commands.unpin, ref, {}, "The thread could not be unpinned.");
      if (!result.ok) return result;
      const now = new Date().toISOString();
      const { snoozedUntil } = thread;
      const back: ReadonlyArray<ThreadUndoStep> = !pinned
        ? planThreadUndo("unpin", thread, { now })
        : snoozedUntil != null && effectiveSnoozed(thread, { now })
          ? [{ action: "snooze", snoozedUntil }]
          : [];
      undoPins.set(keyOf(ref), async () => {
        if (pinned && thread.pinnedAt == null) {
          const unpinned = await run(commands.unpin, ref, {}, "The thread could not be unpinned.");
          if (!unpinned.ok) return unpinned;
          // Pinning reopened it.
          if (thread.settledOverride === "settled")
            return run(commands.settle, ref, {}, "The thread could not be settled again.");
        }
        return undoWith(steps, ref, back);
      });
      return result;
    },
    undoPin: async (ref) => {
      const undo = undoPins.get(keyOf(ref));
      if (!undo) return failure("There is nothing to undo for this thread.");
      const result = await undo();
      if (result.ok) undoPins.delete(keyOf(ref));
      return result;
    },
    moveInList: moveTo,
    regenerateTitle: async (ref) => {
      if (shellOf(ref)?.titleRegeneration != null)
        return failure("A new title is being written already.");
      const answer = await runAtomCommand(
        registry,
        commands.regenerateTitle,
        { environmentId: ref.environmentId, input: { threadId: ref.threadId } },
        QUIET,
      );
      const fallback = "T3 could not write a new title.";
      if (answer._tag !== "Success") {
        const failed = commandResult(answer, hostLabel(ref.environmentId), fallback);
        return failed.ok ? failure(fallback) : failed;
      }
      if (answer.value?.status === "failed") return failure(answer.value.message ?? fallback);
      return { ok: true, title: shellOf(ref)?.title ?? "" };
    },
    autoSettle: (ref, enabled) =>
      run(commands.setAutoSettle, ref, { enabled }, "The setting could not be saved."),
    setGroup: async (refs, wanted) => {
      const threads = refs.flatMap((ref) => shellOf(ref) ?? []);
      if (threads.length !== refs.length) return failure(GONE);
      let group: ThreadGroup | null = null;
      if (wanted !== null && "id" in wanted) {
        group =
          registry
            .get(threadShells.threadShellsAtom)
            .find((thread) => thread.group?.id === wanted.id)?.group ?? null;
        if (group === null) return failure("This group is not there any more.");
      } else if (wanted !== null) {
        const name = threadGroupName(wanted.name);
        if (name === null) return failure("A group needs a name.");
        group = { id: crypto.randomUUID(), name };
      }
      const result = await putInGroup(threads, group);
      return result.ok ? { ok: true, id: group?.id ?? null } : result;
    },
    renameGroup: async (id, name) => {
      const title = threadGroupName(name);
      if (title === null) return failure("A group needs a name.");
      const members = membersOf(id);
      const group = members.find((thread) => thread.group?.icon)?.group ?? members[0]?.group;
      if (!group) return failure("This group is not there any more.");
      return putInGroup(members, { ...group, name: title });
    },
    ...groups.area,
    moveGroup: async (member, to) => {
      const thread = shellOf(member);
      if (!thread?.group) return failure("This thread is in no group any more.");
      const { id } = thread.group;
      const threads = withPlaces(registry.get(threadShells.navigationThreadShellsAtom));
      const members = getThreadListOrderedSection({
        threads,
        section: thread.pinnedAt != null ? "pinned" : "active",
        now: new Date().toISOString(),
      })
        .filter(({ group }) => group?.id === id)
        .map((one): ThreadRef => ({ environmentId: one.environmentId, threadId: one.id }));
      const [first] = members;
      const last = members.at(-1);
      if (first === undefined || last === undefined)
        return failure("A group can only be moved among the pinned or the active threads.");
      if (to !== "bottom") return moveTo(to === "down" ? last : first, to);
      let moved = 0;
      for (const ref of members) {
        const before = new Set(members.slice(0, moved).map(keyOf));
        // Behind those that are down already. The list keeps a group together, so it shows them somewhere else until all are.
        const result = await move(
          ref,
          {
            targetId: null,
            section: thread.pinnedAt != null ? "pinned" : "active",
            placement: "after",
          },
          (rows) => {
            const keyIn = (row: EnvironmentThreadShell) => `${row.environmentId}:${row.id}`;
            const down = (row: EnvironmentThreadShell) => before.has(keyIn(row));
            return [
              ...rows.filter((row) => keyIn(row) === keyOf(ref)),
              ...rows.filter((row) => row.group?.id !== id),
              ...rows.filter(down),
            ];
          },
        );
        if (!result.ok)
          return moved === 0
            ? result
            : failure(`${moved} of ${members.length} threads moved. ${result.message}`);
        moved += 1;
      }
      return done;
    },
    setTags: async (ref, tags) => {
      const thread = shellOf(ref);
      if (thread === null) return failure(GONE);
      const wanted = new Set(tags.map((tag) => tag.trim()).filter((tag) => tag !== ""));
      if ([...wanted].some((tag) => tag.length > 64))
        return failure("A tag has at most 64 letters.");
      const now = new Set(thread.source.tags ?? []);
      const changes = [
        ...[...wanted].filter((tag) => !now.has(tag)).map((tag) => ({ tag, tagged: true })),
        ...[...now].filter((tag) => !wanted.has(tag)).map((tag) => ({ tag, tagged: false })),
      ];
      for (const change of changes) {
        const result = await act(
          services,
          atoms.dispatch,
          ref.environmentId,
          {
            ...change,
            type: "thread.tag.set",
            commandId: CommandId.make(crypto.randomUUID()),
            threadId: ref.threadId,
          },
          "The tags could not be saved.",
        );
        if (!result.ok) return result;
      }
      return done;
    },
    tagFilter: (environmentId) => {
      let filter = tagFilters.get(environmentId);
      if (!filter) {
        const state = createSignal(registry.get(tagFilterAtom(environmentId)));
        registry.subscribe(tagFilterAtom(environmentId), (next) =>
          queueMicrotask(() => state.set(keep(state.get(), next))),
        );
        filter = state;
        tagFilters.set(environmentId, filter);
      }
      return filter;
    },
    setTagFilter: (environmentId, { on, hidden }) =>
      act(
        services,
        atoms.server.updateSettings,
        environmentId,
        {
          patch: {
            ...(on === undefined ? {} : { hideTaggedThreads: on }),
            ...(hidden === undefined ? {} : { hiddenThreadTags: sorted(hidden) }),
          },
        },
        "The filter could not be saved.",
      ),
  };
}
