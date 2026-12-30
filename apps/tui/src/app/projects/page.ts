/** The projects of all machines, in the order people gave them. */
import type { Project } from "../../client/types.ts";
import type { Item } from "../../ui/blocks/list.ts";
import { inked, quiet } from "../../ui/blocks/text.ts";
import { shorten } from "../../ui/text/cells.ts";
import { createFilter } from "../filter.ts";
import { count } from "../format.ts";
import { createList } from "../list.ts";
import { shortFolder } from "../terminal/list.ts";
import type { ThreadList } from "../threads/page.ts";
import type { App } from "../types.ts";
import { folderHint } from "./names.ts";
import { keyOf, type ProjectPage } from "./target.ts";

/** Cells for the name of a machine, as in the list of threads. */
const MACHINE = 20;
const ARCHIVED = "fold:archived";
const ADD = "add";

export function createProjects(app: App, start: Project | null): ProjectPage {
  let archivedOpen = false;
  const filter = createFilter(app, "Name, folder or machine");
  const { query } = filter;

  const all = () => app.overview().projects.filter((project) => !project.scratch);
  const machineOf = (project: Project) =>
    app.overview().hosts.find((host) => host.environmentId === project.environmentId)?.label ?? "";
  const shown = () =>
    all().filter((project) =>
      filter.fits(`${project.title} ${project.path} ${machineOf(project)}`),
    );
  const marked = () => all().find((project) => keyOf(project) === list.mark()) ?? null;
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
    filter.settle();
    if (list.mark() === ADD) {
      app.table.run("project.add");
      return;
    }
    if (!project) {
      if (list.mark() === ARCHIVED) archivedOpen = !archivedOpen;
      app.redraw();
      return;
    }
    app.leave(page);
    app.toList();
    (app.page() as ThreadList).narrow(project.title);
  };

  const items = (): ReadonlyArray<Item> => {
    const found = shown();
    const archived = found.filter((project) => project.archived);
    const open = archivedOpen || query() !== "";
    return [
      ...found.filter((project) => !project.archived).map(rowOf),
      ...(archived.length > 0
        ? [
            { kind: "fold" as const, key: ARCHIVED, label: `${archived.length} archived`, open },
            ...(open ? archived.map(rowOf) : []),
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
    ];
  };
  const list = createList(app, {
    id: "projects",
    columns: 3,
    query,
    items,
    empty: () =>
      query() === ""
        ? "No projects yet. ^K “Add project” takes a folder or clones a repository."
        : "No project matches.",
    enter,
  });
  if (start) list.show(keyOf(start));

  const page: ProjectPage = {
    key: "projects",
    project: marked,
    mark: list.show,
    title: () => ({ text: "Projects" }),
    places: () => ["projects", "read"],
    marked: () => (marked() ? ["project"] : []),
    hints: () =>
      filter.typing()
        ? filter.hints("its threads")
        : [
            "page.step",
            ...(marked() ? [{ id: "page.enter", label: "its threads" }] : []),
            ...(list.mark() === ADD ? [{ id: "page.enter", label: "add one" }] : []),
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
    line: filter.line,
    body: list.body,
    foot: () => {
      const project = marked();
      if (list.mark() === ADD) return [quiet("A folder, a new one, or a repository to clone")];
      if (!project)
        return list.mark() === ARCHIVED ? [quiet("Enter opens or closes this part")] : [];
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
    get moves() {
      return {
        ...list.moves,
        ...filter.moves(),
        copy: () => {
          const project = marked();
          if (project) app.copy(project.path, "Path");
        },
      };
    },
    back: filter.back,
  };
  return page;
}
