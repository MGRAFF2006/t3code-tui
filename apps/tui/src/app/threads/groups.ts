/** Threads that belong together, across projects and machines. */
import type { ProjectIconColor } from "@t3tools/contracts/project";
import type { ThreadGroupMark } from "../../client/areas/manage/types.ts";
import type { ThreadRef, ThreadRow } from "../../client/types.ts";
import { count } from "../format.ts";
import { createNewThread } from "../new-thread/page.ts";
import { projectOf } from "../new-thread/project.ts";
import { needing } from "../rights.ts";
import type { Action, App, PickRow, Possible } from "../types.ts";
import { ticked } from "./many.ts";
import type { ThreadList } from "./page.ts";
import { groupKey } from "./rows.ts";

/** The palette of T3. Its own list would bring Effect into the start of the interface. */
const COLOURS = Object.keys({
  gray: true,
  red: true,
  orange: true,
  amber: true,
  yellow: true,
  lime: true,
  green: true,
  emerald: true,
  teal: true,
  cyan: true,
  sky: true,
  blue: true,
  indigo: true,
  violet: true,
  purple: true,
  fuchsia: true,
  pink: true,
  rose: true,
} satisfies Record<ProjectIconColor, true>) as ReadonlyArray<ProjectIconColor>;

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
        undoes: `The group of ${rows.length === 1 ? `“${rows[0]!.title}”` : count(rows.length, "thread")}`,
        undo: () => putBack(app, rows),
      },
    )
    .then((done) => done && list(app)?.untick(rows));
}

/** Whether a step does something: T3 moves a group as one, and keeps all open groups above the threads without one. */
const canMove =
  (to: "up" | "down") =>
  (app: App): Possible => {
    const group = markedGroup(app);
    if (!group) return false;
    const first = group.rows[0]!;
    if (!first.pinned && app.settings().listOrder === "created")
      return "The list is in the order of age. Settings, “Order” changes that.";
    const last = group.rows.at(-1)!;
    const none = `It is the ${to === "up" ? "first" : "last"} here already.`;
    if (first.pinned) return (to === "up" ? first : last).moves[to] || none;
    const groups = [
      ...new Set(
        app
          .overview()
          .threads.flatMap((row) =>
            row.shelf === "active" && !row.pinned && row.group ? [row.group.id] : [],
          ),
      ),
    ];
    if (groups.length < 2)
      return "It is the only group here, and groups always stand above the other threads.";
    return groups.at(to === "up" ? 0 : -1) === group.id ? none : true;
  };
const moveTo = (to: "up" | "down" | "top") => (app: App) => {
  const group = markedGroup(app);
  if (!group) return;
  list(app)?.mark(groupKey(group.rows[0]!)!);
  void app.act(() => app.client.moveGroup(group.rows[0]!.ref, to));
};

function chooseColour(app: App): void {
  const group = markedGroup(app);
  if (!group) return;
  const put = (color: (typeof COLOURS)[number]) => app.client.colorGroup(group.id, color);
  const before = COLOURS.find((color) => color === group.color);
  app.open({
    kind: "pick",
    title: `Colour of ${group.name}`,
    placeholder: "For T3's other apps. Here colours say how a thread stands",
    enter: "take it",
    rows: (query) =>
      COLOURS.filter((color) => color.includes(query.trim().toLowerCase())).map((color) => ({
        key: color,
        title: color,
        bold: color === before,
        ...(color === before && { right: "now" }),
        run: () =>
          void app.act(() => put(color), {
            say: `${group.name} is ${color} now.${before === undefined ? "" : " ^Z undoes"}`,
            // T3 has no way back to none.
            ...(before !== undefined && { undo: () => put(before) }),
          }),
      })),
  });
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
    "group.up": "orchestration:operate",
    "group.down": "orchestration:operate",
    "group.top": "orchestration:operate",
    "group.color": "orchestration:operate",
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
            if (name === group.name) return null;
            return app.enter(() => app.client.renameGroup(group.id, name), {
              say: "Renamed. ^Z undoes",
              undo: () => app.client.renameGroup(group.id, group.name),
            });
          },
        });
      },
    },
    {
      id: "group.up",
      name: "Move group up",
      terms: ["order", "arrange"],
      keys: ["shift+up"],
      shown: "Shift+↑",
      where: ["list"],
      on: "group",
      when: canMove("up"),
      run: moveTo("up"),
    },
    {
      id: "group.down",
      name: "Move group down",
      terms: ["order", "arrange"],
      keys: ["shift+down"],
      shown: "Shift+↓",
      where: ["list"],
      on: "group",
      when: canMove("down"),
      run: moveTo("down"),
    },
    {
      id: "group.top",
      name: "Move group to the top",
      terms: ["order", "first"],
      on: "group",
      when: canMove("up"),
      run: moveTo("top"),
    },
    {
      id: "group.color",
      name: "Colour of the group",
      terms: ["color", "icon"],
      on: "group",
      when: (app) => markedGroup(app) !== null,
      run: chooseColour,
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
        if (!group) return;
        // The heading has only those beside it, and others can be pinned or settled.
        const all = app.overview().threads.filter((row) => row.group?.id === group.id);
        set(app, all, null, `${group.name} is no group any more.`);
      },
    },
  ],
);
