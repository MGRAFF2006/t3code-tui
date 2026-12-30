/** Threads that belong together, across projects and machines. */
import type { ThreadGroupMark } from "../../client/areas/manage/types.ts";
import type { ThreadRef, ThreadRow } from "../../client/types.ts";
import { count } from "../format.ts";
import { createNewThread } from "../new-thread/page.ts";
import { projectOf } from "../new-thread/project.ts";
import { needing } from "../rights.ts";
import type { Action, App, PickRow } from "../types.ts";
import { ticked } from "./many.ts";
import type { ThreadList } from "./page.ts";

const list = (app: App): ThreadList | null =>
  app.page().places().includes("list") ? (app.page() as ThreadList) : null;
const markedGroup = (app: App) => list(app)?.group() ?? null;
/** What an action is about: the ticked threads, else the one. */
const meant = (app: App): ReadonlyArray<ThreadRow> => {
  const rows = ticked(app);
  const row = app.target();
  return rows.length > 0 ? rows : row ? [row] : [];
};

/** The groups that have a thread outside of the settled ones, as T3 offers them. */
function openGroups(app: App): ReadonlyArray<ThreadGroupMark & { readonly threads: number }> {
  const groups = new Map<string, ThreadGroupMark & { threads: number }>();
  for (const { group, shelf } of app.overview().threads) {
    if (!group || shelf === "settled") continue;
    const known = groups.get(group.id);
    if (known) known.threads += 1;
    else groups.set(group.id, { ...group, threads: 1 });
  }
  return [...groups.values()];
}

const refs = (rows: ReadonlyArray<ThreadRow>): ReadonlyArray<ThreadRef> =>
  rows.map(({ ref }) => ref);

/** Back to where each of them was before. A group without threads is gone, so it is made again under its name. */
async function putBack(app: App, rows: ReadonlyArray<ThreadRow>) {
  for (const members of Map.groupBy(rows, ({ group }) => group?.id ?? null).values()) {
    const { group } = members[0]!;
    const isThere = app.overview().threads.some((row) => row.group?.id === group?.id);
    const back = await app.client.setGroup(
      refs(members),
      group && (isThere ? { id: group.id } : { name: group.name }),
    );
    if (!back.ok) return back;
  }
  return { ok: true as const };
}

function set(
  app: App,
  rows: ReadonlyArray<ThreadRow>,
  group: { readonly id: string } | { readonly name: string } | null,
  say: string,
): void {
  void app
    .act(
      async () => {
        const done = await app.client.setGroup(refs(rows), group);
        return done.ok ? { ok: true } : done;
      },
      {
        say: `${say} ^Z undoes`,
        undoes: `the group of ${rows.length === 1 ? `“${rows[0]!.title}”` : count(rows.length, "thread")}`,
        undo: () => putBack(app, rows),
      },
    )
    .then((done) => done && list(app)?.untick(rows));
}

function chooseGroup(app: App): void {
  const rows = meant(app);
  const what = rows.length === 1 ? "It" : count(rows.length, "thread");
  const verb = rows.length === 1 ? "is" : "are";
  app.open({
    kind: "pick",
    title: `Group for ${rows.length === 1 ? rows[0]!.title : count(rows.length, "thread")}`,
    placeholder: "A group, or the name of a new one",
    enter: "put it there",
    empty: "Write a name to begin the first group.",
    rows: (query): ReadonlyArray<PickRow> => {
      const name = query.trim();
      const groups = openGroups(app);
      return [
        ...groups
          .filter((group) => group.name.toLowerCase().includes(name.toLowerCase()))
          .map((group) => ({
            key: group.id,
            title: group.name,
            right: count(group.threads, "thread"),
            disabled: rows.every((row) => row.group?.id === group.id) ? "already there" : null,
            run: () => set(app, rows, { id: group.id }, `${what} ${verb} now in ${group.name}.`),
          })),
        ...(name === "" || groups.some((group) => group.name === name)
          ? []
          : [
              {
                key: "new",
                title: `New group ${name}`,
                run: () => set(app, rows, { name }, `${what} ${verb} now in ${name}.`),
              },
            ]),
      ];
    },
  });
}

export const groupActions: ReadonlyArray<Action> = needing(
  {
    "thread.group": "orchestration:operate",
    "thread.ungroup": "orchestration:operate",
    "group.rename": "orchestration:operate",
    "group.new": "orchestration:operate",
    "group.disband": "orchestration:operate",
  },
  [
    {
      id: "thread.group",
      name: (app) => (meant(app).some(({ group }) => group) ? "Move to group" : "Add to group"),
      terms: ["organize", "folder", "together"],
      on: "thread",
      many: true,
      when: (app) => meant(app).length > 0,
      run: chooseGroup,
    },
    {
      id: "thread.ungroup",
      name: "Remove from group",
      terms: ["organize", "ungroup"],
      on: "thread",
      many: true,
      when: (app) => meant(app).some(({ group }) => group !== null),
      run: (app) =>
        set(
          app,
          meant(app).filter(({ group }) => group !== null),
          null,
          "No longer in the group.",
        ),
    },
    {
      id: "group.fold",
      name: "Open or close the group",
      on: "group",
      when: (app) => markedGroup(app) !== null,
      run: (app) => list(app)?.moves?.enter?.(),
    },
    {
      id: "group.rename",
      name: "Rename group",
      keys: ["r"],
      where: ["list"],
      on: "group",
      hint: "rename",
      when: (app) => markedGroup(app) !== null,
      run: (app) => {
        const group = markedGroup(app);
        if (!group) return;
        app.open({
          kind: "ask",
          title: "Rename group",
          placeholder: "The new name",
          text: group.name,
          enter: "rename",
          run: (text) => {
            const name = text.trim();
            if (name === "") return "A group needs a name.";
            if (name !== group.name)
              void app.act(() => app.client.renameGroup(group.id, name), {
                say: "Renamed. ^Z undoes",
                undo: () => app.client.renameGroup(group.id, group.name),
              });
            return null;
          },
        });
      },
    },
    {
      id: "group.tick",
      name: "Tick its threads",
      terms: ["settle", "snooze", "archive", "all"],
      keys: ["v"],
      where: ["list"],
      on: "group",
      hint: "tick its threads",
      when: (app) => markedGroup(app) !== null,
      run: (app) => list(app)?.tick(),
    },
    {
      id: "group.new",
      name: "New thread in group",
      terms: ["start"],
      on: "group",
      when: (app) => markedGroup(app) !== null,
      run: (app) => {
        const group = markedGroup(app);
        if (!group) return;
        app.push(
          createNewThread(app, {
            folder: null,
            project: projectOf(app, group.rows[0] ?? null),
            group: { id: group.id, name: group.name },
          }),
        );
      },
    },
    {
      id: "group.disband",
      name: "Ungroup its threads",
      terms: ["disband", "remove"],
      on: "group",
      when: (app) => markedGroup(app) !== null,
      run: (app) => {
        const group = markedGroup(app);
        if (group) set(app, group.rows, null, `${group.name} is no group any more.`);
      },
    },
  ],
);
