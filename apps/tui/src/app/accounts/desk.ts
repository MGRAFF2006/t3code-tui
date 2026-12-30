/** What the pages of a forge share. */
import type { Forge, ForgeHost, Forges } from "../../client/areas/forges/types.ts";
import type { Host } from "../../client/types.ts";
import type { App } from "../types.ts";

export type Rule = ForgeHost["rules"][number];
/** With Claude. Others only have it after a new start. */
export const LATER = "Agents have a change from their next turn.";
export const ruleName = ({ kind, name }: Pick<Rule, "kind" | "name">) =>
  kind === "owner" ? `${name}, all of it` : name;

export interface Desk {
  readonly app: App;
  readonly at: Host;
  readonly live: Forges;
  readonly forge: Forge;
  readonly locked: string | null;
  /** `gh` */
  readonly program: string;
}
