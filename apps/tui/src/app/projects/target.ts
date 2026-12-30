/** Which project an action is about: the marked one on the page of projects, else that of the thread. */
import type { Project } from "../../client/types.ts";
import { projectOf } from "../new-thread/project.ts";
import type { App, Page } from "../types.ts";

export interface ProjectPage extends Page {
  readonly project: () => Project | null;
  readonly mark: (key: string) => void;
}
export const keyOf = ({ environmentId, id }: Pick<Project, "environmentId" | "id">) =>
  `${environmentId}:${id}`;

export const projectPage = (app: App): ProjectPage | null => {
  const page = app.page();
  return page.places().includes("projects") ? (page as ProjectPage) : null;
};

export function targetProject(app: App): Project | null {
  const page = projectPage(app);
  const project = page ? page.project() : projectOf(app, app.target());
  return project?.scratch ? null : project;
}
