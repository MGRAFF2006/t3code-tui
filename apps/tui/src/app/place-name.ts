import type { Title } from "../ui/blocks/bars.ts";
import type { Host, ThreadRow } from "../client/types.ts";
import type { App } from "./types.ts";

/** Where a thread belongs, for titles: its project, and its machine where more than one is known. */
export function placeOf(app: App, row: ThreadRow | null): Pick<Title, "where" | "machine"> {
  if (row === null) return {};
  const { hosts } = app.overview();
  const machine = hosts.find(({ environmentId }) => environmentId === row.ref.environmentId);
  return { where: row.projectTitle, ...(hosts.length > 1 && { machine: machine?.label }) };
}

/** The same in words: `homelab`, or `homelab on nas`. */
export function placeName(app: App, row: ThreadRow | null): string {
  const { where, machine } = placeOf(app, row);
  return [where, machine].filter(Boolean).join(" on ");
}

/** It was removed, or was never there: that is not away. */
export function isHostAway(app: App, environmentId: Host["environmentId"]): boolean {
  const phase = app.overview().hosts.find((host) => host.environmentId === environmentId)?.phase;
  return phase === "reconnecting" || phase === "offline" || phase === "blocked";
}

/** What stands in place of a list that only the machine has. */
export const awayWords = ({ label }: Pick<Host, "label">): string =>
  `${label} is away. Ctrl+R tries it now.`;

/** For the title of a page about one machine: `homelab`, or `homelab, away`. `place` stands for more than its name. */
export const hostPlace = (
  app: App,
  host: Pick<Host, "environmentId" | "label">,
  place: string = host.label,
): string => (isHostAway(app, host.environmentId) ? `${place}, away` : place);
