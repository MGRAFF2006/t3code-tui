import { keptOpen } from "../kept-open.ts";

export const providersOf = keptOpen((app, environmentId) => app.client.providers(environmentId));
