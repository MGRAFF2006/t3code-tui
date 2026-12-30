/** Which machine a page is about at first: the marked one, that of the thread, or the first there is. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentPage } from "../environments/page.ts";
import { connectedHosts } from "../machine-list.ts";
import type { App } from "../types.ts";
import type { MachinePage } from "./page.ts";

export function targetMachine(app: App): EnvironmentId | null {
  const page = app.page();
  const places = page.places();
  const wanted = places.includes("environments")
    ? (page as EnvironmentPage).machine()?.environmentId
    : places.includes("machine")
      ? (page as MachinePage<unknown, unknown>).host()?.environmentId
      : app.target()?.ref.environmentId;
  const hosts = connectedHosts(app);
  return (hosts.find((each) => each.environmentId === wanted) ?? hosts[0])?.environmentId ?? null;
}
