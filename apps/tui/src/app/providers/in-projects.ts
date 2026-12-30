/** An agent that is on or off for one project, whatever the machine says. */
import type { AgentSettings } from "../../client/areas/agent-settings/types.ts";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Project } from "../../client/types.ts";
import { SYMBOLS } from "../../ui/icons.ts";
import type { App } from "../types.ts";
import type { Agent } from "./steps.ts";

const wordsOf = (on: boolean) => (on ? "on" : "off");

export const projectsOn = (app: App, { host }: Agent): ReadonlyArray<Project> =>
  app
    .overview()
    .projects.filter(
      ({ environmentId, scratch, archived }) =>
        environmentId === host.environmentId && !scratch && !archived,
    );

export function inProjectsWords(live: AgentSettings): string {
  const { inProjects } = live.get();
  const [on, off] = [true, false].map(
    (which) => inProjects.filter((one) => one.on === which).length,
  );
  return (
    [...(on! > 0 ? [`on in ${on}`] : []), ...(off! > 0 ? [`off in ${off}`] : [])].join(", ") ||
    "as here"
  );
}

export function openInProjects(app: App, agent: Agent, live: AgentSettings): void {
  const { info, host } = agent;
  const own = (id: ProjectId) => live.get().inProjects.find(({ projectId }) => projectId === id);
  const choose = ({ id, title }: Project) => {
    const now = own(id)?.on ?? null;
    const set = (next: boolean | null) =>
      void app
        .act(() => live.setInProject(id, next), {
          undo: () => live.setInProject(id, now),
          say:
            next === null
              ? `${title} does as ${host.label} says.`
              : `${info.name} is ${wordsOf(next)} in ${title}.`,
        })
        .then(() => openInProjects(app, agent, live));
    const label = (words: string, which: boolean | null) =>
      `${words}${which === now ? `  ${SYMBOLS.done}` : ""}`;
    app.open({
      kind: "choose",
      title: `${info.name} in ${title}`,
      answers: [
        {
          key: "1",
          label: label(`As ${host.label} says`, null),
          note: wordsOf(info.enabled),
          run: () => set(null),
        },
        { key: "2", label: label("On", true), run: () => set(true) },
        { key: "3", label: label("Off", false), run: () => set(false) },
      ],
    });
  };
  app.open({
    kind: "pick",
    title: `${info.name} in projects`,
    placeholder: "Type to filter",
    empty: "No project is called that.",
    enter: "change",
    rows: (query) =>
      projectsOn(app, agent)
        .filter(({ title }) => title.toLowerCase().includes(query.trim().toLowerCase()))
        .map((project) => {
          const one = own(project.id);
          return {
            key: project.id,
            title: project.title,
            bold: one !== undefined,
            note: one ? `${wordsOf(one.on)}, only here` : wordsOf(info.enabled),
            run: () => choose(project),
          };
        }),
  });
}
