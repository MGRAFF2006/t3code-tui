/** What only a picture can do happens in T3 Code in the browser: a thread with its tabs and devices beside it. */
import type { ThreadRef } from "../../client/types.ts";
import { browse } from "../browse.ts";
import type { App } from "../types.ts";

export function openView(app: App, { environmentId, threadId }: ThreadRef): void {
  browse(
    app,
    app.client.webPage(environmentId, `/${environmentId}/${threadId}`),
    "What you capture there waits in the box there.",
  );
}
