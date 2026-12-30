/** The tools of a machine or of one project. They stay open once looked at. */
import type { Tools } from "../../client/areas/tools/types.ts";
import type { Host, Project } from "../../client/types.ts";
import { connectedHosts } from "../machine-list.ts";
import type { App } from "../types.ts";

export interface Place {
  readonly host: Host;
  readonly project: Project | null;
}

export const placeKey = ({ host, project }: Place) => `${host.environmentId}:${project?.id ?? ""}`;
export const placeName = ({ host, project }: Place) => project?.title ?? host.label;

/** Machines, then their projects. */
export const placesOf = (app: App): ReadonlyArray<Place> => {
  const hosts = connectedHosts(app);
  return [
    ...hosts.map((host) => ({ host, project: null })),
    ...hosts.flatMap((host) =>
      app
        .overview()
        .projects.filter(
          ({ environmentId, scratch, archived }) =>
            environmentId === host.environmentId && !scratch && !archived,
        )
        .map((project) => ({ host, project })),
    ),
  ];
};

const opened = new WeakMap<App, Map<string, Tools>>();
export function toolsOf(app: App, place: Place): Tools {
  const all = opened.get(app) ?? new Map<string, Tools>();
  opened.set(app, all);
  const key = placeKey(place);
  const known = all.get(key);
  if (known) return known;
  const tools = app.client.tools(place.host.environmentId, place.project?.id);
  tools.subscribe(() => app.redraw("data"));
  all.set(key, tools);
  return tools;
}

export function pickPlace(app: App, now: Place, title: string, go: (place: Place) => void): void {
  app.open({
    kind: "pick",
    title,
    placeholder: "A machine or a project",
    enter: "show",
    rows: (query) =>
      placesOf(app)
        .filter((place) =>
          `${placeName(place)} ${place.host.label}`
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        )
        .map((place) => ({
          key: placeKey(place),
          title: placeName(place),
          note: place.project ? `project on ${place.host.label}` : "machine",
          bold: placeKey(place) === placeKey(now),
          run: () => go(place),
        })),
  });
}
