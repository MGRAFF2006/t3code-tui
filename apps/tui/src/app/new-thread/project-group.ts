/** The projects of all machines as choices for a new thread, with "No project" and what makes a new one. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Project } from "../../client/types.ts";
import { openAdd } from "../projects/add.ts";
import { folderHint } from "../projects/names.ts";
import type { App, OptionGroup } from "../types.ts";
import { scratchProject } from "./project.ts";

export function projectGroup(
  app: App,
  now: Project | null,
  host: {
    /** The machine they come from. Of projects with the same name, its own is the likely one. */
    readonly home: EnvironmentId | undefined;
    /** `why` stands behind the project. `isNamed`: the person said on which machine. */
    readonly use: (project: Project, why: string, isNamed: boolean) => void;
  },
): OptionGroup {
  const { projects, hosts } = app.overview();
  const label = (each: Project) =>
    hosts.length > 1
      ? (hosts.find(({ environmentId }) => environmentId === each.environmentId)?.label ?? "")
      : "";
  return {
    name: "Project",
    values: [
      ...projects
        .filter((each) => !each.scratch && !each.archived)
        .toSorted(
          (a, b) => Number(b.environmentId === host.home) - Number(a.environmentId === host.home),
        )
        .map((each) => ({
          key: `project:${each.environmentId}:${each.id}`,
          label: each.title,
          note: [folderHint(app, each), label(each)].filter(Boolean).join("  "),
          terms: `${folderHint(app, each) ?? ""} ${label(each)}`,
          on: each === now,
          set: () => host.use(each, each.path, true),
        })),
      ...hosts
        .filter(({ phase }) => phase === "connected")
        .map((each) => ({
          key: `scratch:${each.environmentId}`,
          label: "No project",
          note: hosts.length > 1 ? each.label : "",
          terms: `scratch ${each.label}`,
          on: now?.scratch === true && now.environmentId === each.environmentId,
          set: () =>
            void scratchProject(app, each.environmentId).then((found) => {
              if (found) host.use(found, "a folder of its own", false);
            }),
        })),
      {
        key: "project:add",
        label: "Add project",
        note: "a folder, or a repository to clone",
        terms: "clone new",
        on: false,
        set: () => openAdd(app, (added) => host.use(added, added.path, false)),
      },
    ],
  };
}
