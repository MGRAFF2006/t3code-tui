import { keptOpen } from "../kept-open.ts";

export const workflowsOf = keptOpen((app, environmentId) => app.client.workflows(environmentId));
