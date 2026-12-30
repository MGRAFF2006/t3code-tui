/** What an answer may still do here when it comes: somebody can have gone on, or have left the thread. */
import type { Desk } from "./types.ts";

export function whenBack({ app, box }: Pick<Desk, "app" | "box">) {
  const mode = box.mode();
  return {
    /** For the cursor, sheets and pages. */
    isHere: app.here(),
    /** The box still holds what it held then: the draft, or the same message that is edited. */
    isSameBox: () => !box.isClosed() && box.mode() === mode,
  };
}
