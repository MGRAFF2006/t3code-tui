/** Undo for the page of a file: only there, where one sees what comes back. */
import type { Result } from "../../client/types.ts";
import type { App, Page } from "../types.ts";

export function undoOn(
  app: App,
  page: Page,
  /** `Edit of README.md` */
  what: string,
  run: () => Promise<Result>,
): void {
  app.undo.push(async () => {
    if (app.page() !== page)
      return { ok: false, message: `${what} was not undone. That only works on its page.` };
    const result = await run();
    // After the general word for it, which comes with the result.
    if (result.ok) app.clock.later(0, () => app.say(`${what} undone.`));
    return result;
  });
}
