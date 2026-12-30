import { keptOpen } from "../kept-open.ts";

export const tasksOf = keptOpen((app, environmentId) => app.client.scheduledTasks(environmentId));
