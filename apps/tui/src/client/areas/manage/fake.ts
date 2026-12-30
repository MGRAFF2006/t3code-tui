import { fail, type Simulation } from "../../fake-simulate.ts";
import { createSignal, type Source } from "../../signal.ts";
import type { Result, ThreadRef, ThreadRow } from "../../types.ts";
import type { GroupArea } from "./groups.ts";
import type { ArchivedThread, ManageArea, ManagedRow, TagFilter } from "./types.ts";

export const PLAIN: ManagedRow = {
  moves: { up: false, down: false },
  titleRunning: false,
  autoSettle: true,
  group: null,
  tags: [],
  link: null,
};

const place = (row: ThreadRow) =>
  row.shelf !== "active" ? row.shelf : row.pinned ? "pinned" : "active";
const MOVABLE: ReadonlySet<string> = new Set(["pinned", "active"]);

/** Members of a group follow its first one, and every row knows where it can go. Unchanged rows stay the same. */
export function arrange(rows: ReadonlyArray<ThreadRow>): ReadonlyArray<ThreadRow> {
  const sections = Map.groupBy(rows, place);
  return [...sections].flatMap(([section, members]) => {
    const placed = [...Map.groupBy(members, (row) => row.group?.id ?? row.key).values()].flat();
    return placed.map((row, index): ThreadRow => {
      const up = MOVABLE.has(section) && index > 0;
      const down = MOVABLE.has(section) && index < placed.length - 1;
      return row.moves.up === up && row.moves.down === down ? row : { ...row, moves: { up, down } };
    });
  });
}

export interface ManageWorld {
  readonly row: (ref: ThreadRef) => ThreadRow | undefined;
  readonly rows: () => ReadonlyArray<ThreadRow>;
  readonly change: (ref: ThreadRef, patch: Partial<ThreadRow>) => void;
  /** Puts the threads in this order from now on. */
  readonly order: (keys: ReadonlyArray<string>) => void;
  /** Takes the thread out of the list. The returned function puts it back. */
  readonly remove: (ref: ThreadRef) => () => void;
  readonly now: number;
}

const ok: Result = { ok: true };

export function fakeManage(simulation: Simulation, world: ManageWorld): ManageArea & GroupArea {
  const archived = createSignal<{
    readonly loading: boolean;
    readonly problem: string | null;
    readonly threads: ReadonlyArray<ArchivedThread>;
  }>({ loading: false, problem: null, threads: [] });
  const back = new Map<string, () => void>();
  const before = new Map<string, Partial<ThreadRow>>();
  const filters = new Map<string, Source<TagFilter>>();
  let groups = 0;
  const keyOf = (ref: ThreadRef) => `${ref.environmentId}:${ref.threadId}`;
  const on = (action: string, ref: ThreadRef, work: (row: ThreadRow) => Result): Promise<Result> =>
    simulation.act(action, ref.environmentId, () => {
      const row = world.row(ref);
      return row ? work(row) : fail("This thread was deleted.");
    });
  const drop = (key: string) =>
    archived.set({
      ...archived.get(),
      threads: archived.get().threads.filter((thread) => thread.key !== key),
    });
  const filterOf = (environmentId: string) => {
    const filter =
      filters.get(environmentId) ??
      createSignal<TagFilter>({ on: false, hidden: [], known: ["later", "private"] });
    filters.set(environmentId, filter);
    return filter;
  };
  return {
    archiveThread: (ref) =>
      on("archiveThread", ref, (row) => {
        if (row.status === "working") return fail("The agent is working. Stop it first.");
        back.set(row.key, world.remove(ref));
        archived.set({
          ...archived.get(),
          threads: [
            {
              ref,
              key: row.key,
              title: row.title,
              projectTitle: row.projectTitle,
              hostLabel: row.hostLabel,
              archivedAt: world.now,
              branch: row.branch,
            },
            ...archived.get().threads,
          ],
        });
        return ok;
      }),
    unarchiveThread: (ref) =>
      simulation.act("unarchiveThread", ref.environmentId, () => {
        const restore = back.get(keyOf(ref));
        if (!restore) return fail("This thread is not in the archive.");
        restore();
        back.delete(keyOf(ref));
        drop(keyOf(ref));
        return ok;
      }),
    archivedThreads: () => ({ ...archived, close: () => {} }),
    deleteThread: (ref) =>
      simulation.act("deleteThread", ref.environmentId, () => {
        if (world.row(ref)) world.remove(ref);
        else if (!back.delete(keyOf(ref))) return fail("This thread was deleted.");
        drop(keyOf(ref));
        return ok;
      }),
    pin: (ref, pinned) =>
      on("pin", ref, ({ pinned: was, shelf, snoozedUntil }) => {
        before.set(keyOf(ref), { pinned: was, shelf, snoozedUntil });
        world.change(ref, pinned ? { pinned, shelf: "active", snoozedUntil: null } : { pinned });
        return ok;
      }),
    undoPin: (ref) =>
      on("undoPin", ref, () => {
        const patch = before.get(keyOf(ref));
        if (!patch) return fail("There is nothing to undo for this thread.");
        before.delete(keyOf(ref));
        world.change(ref, patch);
        return ok;
      }),
    moveInList: (ref, to) =>
      on("moveInList", ref, (row) => {
        const keys = world.rows().map(({ key }) => key);
        const section = world.rows().filter((other) => place(other) === place(row));
        const index = section.indexOf(row);
        const goal =
          to === "top" ? 0 : to === "bottom" ? section.length - 1 : index + (to === "up" ? -1 : 1);
        const other = section[goal];
        if (!MOVABLE.has(place(row)) || !other) return fail("It cannot go further.");
        if (other === row) return ok;
        const rest = keys.filter((key) => key !== row.key);
        rest.splice(rest.indexOf(other.key) + (goal > index ? 1 : 0), 0, row.key);
        world.order(rest);
        return ok;
      }),
    regenerateTitle: async (ref) => {
      const row = world.row(ref);
      if (!row) return fail("This thread was deleted.");
      world.change(ref, { titleRunning: true });
      const result = await simulation.act("regenerateTitle", ref.environmentId, () => ok);
      const title = `${row.title} in short`;
      world.change(ref, { titleRunning: false, ...(result.ok ? { title } : {}) });
      return result.ok ? { ok: true, title } : result;
    },
    autoSettle: (ref, autoSettle) =>
      on("autoSettle", ref, () => {
        world.change(ref, { autoSettle });
        return ok;
      }),
    setGroup: (refs, group) =>
      simulation.act("setGroup", refs[0]?.environmentId ?? null, () => {
        const known =
          group && "id" in group
            ? world.rows().find((row) => row.group?.id === group.id)?.group
            : group && { id: `fake-group-${(groups += 1)}`, name: group.name, color: null };
        if (known === undefined) return fail("This group is not there any more.");
        for (const ref of refs) world.change(ref, { group: known });
        return { ok: true as const, id: known?.id ?? null };
      }),
    renameGroup: (id, name) =>
      simulation.act("renameGroup", null, () => {
        for (const { ref, group } of world.rows())
          if (group?.id === id) world.change(ref, { group: { ...group, name } });
        return ok;
      }),
    colorGroup: (id, color) =>
      simulation.act("colorGroup", null, () => {
        const members = world.rows().filter(({ group }) => group?.id === id);
        for (const { ref, group } of members) world.change(ref, { group: { ...group!, color } });
        return members.length > 0 ? ok : fail("This group is not there any more.");
      }),
    moveGroup: (member, to) =>
      on("moveGroup", member, (row) => {
        if (!row.group) return fail("This thread is in no group any more.");
        const rows = world.rows();
        const blocks = [
          ...Map.groupBy(
            rows.filter((other) => place(other) === place(row)),
            (other) => other.group?.id ?? other.key,
          ).values(),
        ];
        const at = blocks.findIndex((block) => block.includes(row));
        const goal =
          to === "top" ? 0 : to === "bottom" ? blocks.length - 1 : at + (to === "up" ? -1 : 1);
        if (!MOVABLE.has(place(row)) || !blocks[goal]) return fail("It cannot go further.");
        const [block] = blocks.splice(at, 1);
        blocks.splice(goal, 0, block!);
        const here = blocks.flat();
        const keys = rows.map(({ key }) => key).filter((key) => !here.some((o) => o.key === key));
        world.order([...here.map(({ key }) => key), ...keys]);
        return ok;
      }),
    disbandGroup: (id) =>
      simulation.act("disbandGroup", null, () => {
        const members = world.rows().filter(({ group }) => group?.id === id);
        for (const { ref } of members) world.change(ref, { group: null });
        return members.length > 0 ? ok : fail("This group is not there any more.");
      }),
    setTags: (ref, tags) =>
      on("setTags", ref, () => {
        world.change(ref, { tags });
        return ok;
      }),
    tagFilter: (environmentId) => filterOf(environmentId),
    setTagFilter: (environmentId, change) =>
      simulation.act("setTagFilter", environmentId, () => {
        const filter = filterOf(environmentId);
        filter.set({ ...filter.get(), ...change });
        return ok;
      }),
  };
}
