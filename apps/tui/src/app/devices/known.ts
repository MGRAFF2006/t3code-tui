import { keptOpen } from "../kept-open.ts";

export const devicesOf = keptOpen((app, environmentId) => app.client.devices(environmentId));
