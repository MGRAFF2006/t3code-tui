/** Settings about what asks first. */
import { ASKS, type Asks } from "../settings.ts";
import type { App } from "../types.ts";
import { one, ticks } from "./own.ts";
import type { Setting } from "./types.ts";

const NAMES: Readonly<Record<Asks, string>> = {
  delete: "deleting a thread",
  closeTerminal: "closing a terminal",
  archive: "archiving",
  unpin: "unpinning",
};

export const askingSettings = (app: App): ReadonlyArray<Setting> => [
  ticks(app, "askBefore", () => ASKS.map((what) => [what, NAMES[what]] as const), {
    group: "Asking",
    name: "Ask before",
    terms: ["confirm", "confirmation", "delete", "archive", "unpin", "terminal", "close"],
    about: "Several at once are never deleted unasked. A terminal can look idle for a minute.",
    none: "nothing of these",
  }),
  one(
    app,
    "quits",
    [
      ["once", "at once"],
      ["twice", "when pressed twice"],
    ],
    {
      group: "Asking",
      name: `${app.table.keyOf(app.table.find("app.quit")!)} quits`,
      terms: ["quit", "exit", "close", "confirm"],
      about: "Nothing is lost by it, and the agents go on. ^C always needs two.",
    },
  ),
];
