/** `o` on the two lists: which rows are shown, by a view of ours or a saved one. */
import { icon } from "../../ui/icons.ts";
import { matching } from "../matching.ts";
import type { App, PickRow } from "../types.ts";

/** What a list shows. `search` goes to the forge, `project` only hides rows here. */
export interface View<Search> {
  readonly name: string;
  readonly search: Search;
  readonly project: string | null;
}

export interface Views<Search> {
  /** Where the saved ones are kept. */
  readonly id: string;
  readonly title: string;
  readonly fixed: ReadonlyArray<{ readonly name: string; readonly search: Search }>;
  /** Switches that belong to the search, such as its order. */
  readonly switches?: (
    search: Search,
  ) => ReadonlyArray<{ readonly name: string; readonly search: Search }>;
}

const alike = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function readSaved<Search>(app: App, { id, fixed }: Views<Search>): ReadonlyArray<View<Search>> {
  try {
    const all: unknown = JSON.parse(app.kept.read(`views:${id}`) ?? "[]");
    if (!Array.isArray(all)) return [];
    return all.flatMap((each: Partial<View<Search>> | null) =>
      typeof each?.name === "string" && typeof each.search === "object"
        ? // An older version may have saved fewer fields.
          [
            {
              name: each.name,
              search: { ...fixed[0]!.search, ...each.search },
              project: each.project ?? null,
            },
          ]
        : [],
    );
  } catch {
    return [];
  }
}

export function openViews<Search>(
  app: App,
  views: Views<Search>,
  now: { readonly search: Search; readonly project: string | null },
  projects: ReadonlyArray<string>,
  show: (view: { readonly search: Search; readonly project: string | null }) => void,
): void {
  let saved = readSaved(app, views);
  const save = (next: ReadonlyArray<View<Search>>, words: string) => {
    saved = next;
    const problem = app.kept.write(
      `views:${views.id}`,
      next.length === 0 ? null : JSON.stringify(next),
    );
    if (problem === null) app.say(words);
    else app.fail(problem);
  };
  const tick = (on: boolean) => ({ on, icon: on ? icon("done") : undefined });
  const isNow = (search: Search, project: string | null) =>
    alike(search, now.search) && project === now.project;

  const askName = () =>
    app.open({
      kind: "ask",
      title: "Name of this view",
      placeholder: "Such as Reviews for the display",
      enter: "save",
      run: (text) => {
        const name = text.trim();
        if (name === "") return "Give it a name first.";
        const others = saved.filter((each) => each.name !== name);
        save([...others, { name, ...now }], "Saved. o has it.");
        return null;
      },
    });
  const pickRemoval = () =>
    app.open({
      kind: "pick",
      title: "Remove a saved view",
      placeholder: "Type to filter",
      enter: "remove",
      rows: (query) =>
        matching(saved, query.trim(), ({ name }) => [name]).map((view) => ({
          key: view.name,
          title: view.name,
          run: () => {
            const before = saved;
            save(
              saved.filter((each) => each !== view),
              "Removed. ^Z undoes",
            );
            app.undo.push(async () => {
              save(before, "It is back.");
              return { ok: true };
            });
          },
        })),
    });

  const rows: ReadonlyArray<PickRow & { readonly terms?: string }> = [
    ...saved.map((view) => ({
      key: `saved:${view.name}`,
      ...tick(isNow(view.search, view.project)),
      title: view.name,
      right: "saved",
      run: () => show(view),
    })),
    ...views.fixed.map(({ name, search }) => ({
      key: `fixed:${name}`,
      ...tick(isNow(search, null)),
      title: name,
      run: () => show({ search, project: null }),
    })),
    ...(views.switches?.(now.search) ?? []).map(({ name, search }) => ({
      key: `switch:${name}`,
      title: name,
      run: () => show({ search, project: now.project }),
    })),
    ...(projects.length > 1 || now.project !== null
      ? [null, ...projects].map((project) => ({
          key: `project:${project ?? ""}`,
          ...tick(project === now.project),
          title: project === null ? "All projects" : `Only ${project}`,
          right: "project",
          run: () => show({ search: now.search, project }),
        }))
      : []),
    { key: "save", title: "Save what is shown now as a view", run: askName },
    ...(saved.length > 0
      ? [{ key: "remove", title: "Remove a saved view", run: pickRemoval }]
      : []),
  ];
  app.open({
    kind: "pick",
    title: views.title,
    placeholder: "Type a view or project",
    enter: "show",
    rows: (query) => matching(rows, query.trim(), ({ title, right }) => [title, right ?? ""]),
  });
}
