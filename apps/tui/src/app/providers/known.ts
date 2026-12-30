/** The agents of each machine that was looked at. They stay known, so that the page has them at once the next time. */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Providers } from "../../client/areas/providers/types.ts";
import type { App } from "../types.ts";

const opened = new WeakMap<App, Map<EnvironmentId, Providers>>();

export function providersOf(app: App, environmentId: EnvironmentId): Providers {
  const all = opened.get(app) ?? new Map<EnvironmentId, Providers>();
  opened.set(app, all);
  const known = all.get(environmentId);
  if (known) return known;
  const providers = app.client.providers(environmentId);
  providers.subscribe(() => app.redraw("data"));
  all.set(environmentId, providers);
  return providers;
}
