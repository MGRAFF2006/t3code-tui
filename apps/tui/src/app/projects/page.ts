/** The projects of all machines, in the order people gave them. */
import type { Project } from "../../client/types.ts";
import { lineAgain, type LineState, lineText } from "../../ui/blocks/line.ts";
import { drawList } from "../../ui/blocks/list-draw.ts";
import {
  type Arranged,
  arrange,
  type Item,
  LIST_START,
  type ListState,
  markKey,
  move,
  page as turnList,
  reconcile,
  scroll,
} from "../../ui/blocks/list.ts";
import { inked, quiet, QUIET } from "../../ui/blocks/text.ts";
import { shorten } from "../../ui/text/cells.ts";
import { count } from "../format.ts";
import { shortFolder } from "../terminal/list.ts";
import type { ThreadList } from "../threads/page.ts";
import type { App } from "../types.ts";
import { folderHint } from "./names.ts";
import { keyOf, type ProjectPage } from "./target.ts";

/** Cells for the name of a machine, as in the list of threads. */
const MACHINE = 20;
const ARCHIVED = "fold:archived";
const ADD = "add";
const EMPTY: Arranged = { body: [], pinned: [] };

export function createProjects(app: App, start: Project | null): ProjectPage {
  let state: ListState = LIST_START;
  let list: Arranged = EMPTY;
  let height = 10;
  let archivedOpen = false;
  let filter: LineState | null = null;
  let typing = false;
  let wanted = start && keyOf(start);

  const all = () => app.overview().projects.filter((project) => !project.scratch);
  const query = () => (filter ? lineText(filter).trim().toLowerCase() : "");
  const machineOf = (project: Project) =>
    app.overview().hosts.find((host) => host.environmentId === project.environmentId)?.label ?? "";
  const shown = () => {
    const words = query().split(/\s+/u).filter(Boolean);
    return all().filter((project) => {
      const text = `${project.title} ${project.path} ${machineOf(project)}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  };
  const marked = () => all().find((project) => keyOf(project) === state.mark) ?? null;
  const set = (next: ListState) => {
    state = next;
    app.redraw();
  };
  const rowOf = (project: Project): Item => ({
    kind: "row",
    key: keyOf(project),
    icon: null,
    title: project.title,
    note: folderHint(app, project),
    tone: project.archived ? "quiet" : "normal",
    columns: [
      quiet(project.pinned ? "Pinned" : ""),
      quiet(project.threads === 0 ? "" : count(project.threads, "thread")),
      quiet(app.overview().hosts.length > 1 ? shorten(machineOf(project), MACHINE) : ""),
    ],
  });
  const enter = () => {
    const project = marked();
    typing = false;
    if (state.mark === ADD) {
      app.table.run("project.add");
      return;
    }
    if (!project) {
      if (state.mark === ARCHIVED) archivedOpen = !archivedOpen;
      app.redraw();
      return;
    }
    app.leave(page);
    app.toList();
    (app.page() as ThreadList).narrow(project.title);
  };

  const page: ProjectPage = {
    key: "projects",
    project: marked,
    mark: (key) => {
      wanted = key;
    },
    title: () => ({ text: "Projects" }),
    places: () => ["projects", "read"],
    marked: () => (marked() ? ["project"] : []),
    hints: () =>
      typing
        ? [
            { id: "page.enter", label: "its threads" },
            { id: "page.other", label: "keep the filter" },
            { keys: "↑↓", label: "move" },
            { id: "page.back", label: "clear" },
          ]
        : [
            "page.step",
            ...(marked() ? [{ id: "page.enter", label: "its threads" }] : []),
            ...(state.mark === ADD ? [{ id: "page.enter", label: "add one" }] : []),
            "page.filter",
            "app.menu",
            "page.back",
            "app.new",
          ],
    status: () => {
      const own = all().filter((project) => !project.archived);
      if (query() !== "")
        return {
          left: [quiet("Filter "), { text: query() }],
          right: [quiet(`${shown().length} of ${all().length}`)],
        };
      return { left: [], right: own.length === 0 ? [] : [quiet(count(own.length, "project"))] };
    },
    line: () =>
      typing && filter
        ? {
            state: filter,
            placeholder: "Name, folder or machine",
            focused: true,
            change: (next) => {
              const before = query();
              filter = next;
              if (before !== query()) state = LIST_START;
            },
            focus: () => {},
          }
        : null,
    body: (surface, view) => {
      height = surface.height;
      const found = shown();
      const archived = found.filter((project) => project.archived);
      const isOpen = archivedOpen || query() !== "";
      list = arrange([
        ...found.filter((project) => !project.archived).map(rowOf),
        ...(archived.length > 0
          ? [
              {
                kind: "fold" as const,
                key: ARCHIVED,
                label: `${archived.length} archived`,
                open: isOpen,
              },
              ...(isOpen ? archived.map(rowOf) : []),
            ]
          : []),
        ...(found.length > 0 && query() === ""
          ? [
              {
                kind: "row" as const,
                key: ADD,
                icon: null,
                title: "Add project",
                tone: "quiet" as const,
                columns: [],
              },
            ]
          : []),
      ]);
      state = reconcile(state, list, height);
      if (wanted !== null) {
        state = markKey(state, list, height, wanted);
        if (state.mark === wanted) wanted = null;
      }
      if (list.body.length === 0) {
        surface.text(
          3,
          1,
          query() === ""
            ? "No projects yet. ^K “Add project” takes a folder or clones a repository."
            : "No project matches.",
          QUIET,
          surface.width - 4,
        );
        return { above: 0, below: 0 };
      }
      const { above } = drawList(surface, {
        list,
        state,
        columns: [{}, {}, {}],
        focused: view.active,
        callingWords: () => "",
        onClick: (key) => {
          app.focusPage();
          state = markKey(state, list, height, key);
          enter();
        },
        onWheel: (by) => set(scroll(state, list, height, by)),
      });
      return { above, below: 0 };
    },
    foot: () => {
      const project = marked();
      if (state.mark === ADD) return [quiet("A folder, a new one, or a repository to clone")];
      if (!project)
        return state.mark === ARCHIVED ? [quiet("Enter opens or closes this part")] : [];
      const phase = app
        .overview()
        .hosts.find((host) => host.environmentId === project.environmentId)?.phase;
      return [
        { text: shortFolder(project.path) },
        ...(project.repository ? [quiet("   a repository")] : []),
        ...(project.archived ? [quiet("   Archived")] : []),
        ...(phase !== undefined && phase !== "connected"
          ? [inked(`   ${machineOf(project)} is not connected`, "woke")]
          : []),
      ];
    },
    moves: {
      step: (by) => set(move(state, list, height, by)),
      turn: (by) => set(turnList(state, list, height, by)),
      edge: (to) => set(move(state, list, height, to === "start" ? -Infinity : Infinity)),
      enter,
      other: () => {
        typing = !typing && filter !== null;
        app.redraw();
      },
      filter: () => {
        filter = lineAgain(filter);
        typing = true;
        app.redraw();
      },
      copy: () => {
        const project = marked();
        if (project) app.copy(project.path, "Path");
      },
    },
    back: () => {
      if (filter === null) return false;
      filter = null;
      typing = false;
      return true;
    },
  };
  return page;
}
