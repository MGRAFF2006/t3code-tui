import type { ThreadRow } from "../client/types.ts";
import type { App } from "./types.ts";

/** Where a thread belongs, for titles: `homelab`, and `homelab on nas` where more than one machine is known. */
export function placeName(app: App, row: ThreadRow | null): string {
  if (row === null) return "";
  const { hosts } = app.overview();
  const machine = hosts.find(({ environmentId }) => environmentId === row.ref.environmentId);
  return [row.projectTitle, hosts.length > 1 ? machine?.label : null].filter(Boolean).join(" on ");
}
