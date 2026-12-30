/** Undo for the page of a file, named by what it takes back. The program asks before it when somebody left meanwhile. */
import type { Result } from "../../client/types.ts";
import type { App } from "../types.ts";

export function undoOn(
  app: App,
  /** `Edit of README.md` */
  what: string,
  run: () => Promise<Result>,
  /** Said along with it. */
  more: () => string = () => "",
): void {
  app.undo.push(async () => {
    const result = await run();
    // After the general words for it, which come with the result.
    if (result.ok) app.clock.later(0, () => app.say(`${what} undone.${more()}`));
    return result;
  });
}
