import type { AgentSettings } from "../../client/areas/agent-settings/types.ts";
import { keptOpen } from "../kept-open.ts";
import { connectedHosts } from "../machine-list.ts";
import type { App } from "../types.ts";
import type { Agent } from "./steps.ts";

export const providersOf = keptOpen((app, environmentId) => app.client.providers(environmentId));

const settings = new WeakMap<App, Map<string, AgentSettings>>();

export const agentKey = ({ host, info }: Agent) => `agent:${host.environmentId}:${info.id}`;

/** They stay open once looked at, like everything a machine tells about itself. */
export function agentSettingsOf(app: App, agent: Agent): AgentSettings {
  const all = settings.get(app) ?? new Map<string, AgentSettings>();
  settings.set(app, all);
  const key = agentKey(agent);
  const known = all.get(key);
  if (known) return known;
  const live = app.client.agentSettings(agent.host.environmentId, agent.info.id);
  live.subscribe(() => app.redraw("data"));
  all.set(key, live);
  return live;
}

export const agentsOf = (app: App): ReadonlyArray<Agent> =>
  connectedHosts(app).flatMap((host) =>
    providersOf(app, host.environmentId)
      .get()
      .providers.map((info) => ({ host, info })),
  );

export function forgetAgent(app: App, agent: Agent): void {
  agentSettingsOf(app, agent).close();
  settings.get(app)?.delete(agentKey(agent));
}
