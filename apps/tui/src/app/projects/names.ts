/** Two projects can have the same name. Then the folder says which one it is. */
import type { Project } from "../../client/types.ts";
import { shortFolder } from "../terminal/list.ts";
import type { App } from "../types.ts";

export const folderHint = (app: App, { id, environmentId, title, path }: Project) =>
  app
    .overview()
    .projects.some(
      (each) =>
        !each.scratch &&
        each.title === title &&
        (each.id !== id || each.environmentId !== environmentId),
    )
    ? shortFolder(path)
    : undefined;
