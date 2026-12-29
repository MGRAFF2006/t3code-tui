/** Stands beside the list in a wide terminal while no thread is open. */
import { bold, quiet, QUIET } from "../../ui/blocks/text.ts";
import type { App, Page } from "../types.ts";

export const createNothing = (app: App): Page => ({
  key: "nothing",
  title: () => ({ text: "" }),
  places: () => [],
  hints: () => [],
  status: () => ({ left: [], right: [] }),
  foot: () => [],
  body: (surface) => {
    const y = Math.max(0, Math.floor((surface.height - 3) / 2));
    if (app.overview().threads.length > 0)
      surface.text(3, y, [bold("Enter"), quiet(" opens the marked thread")]);
    surface.text(3, y + 1, [bold("^N"), { text: "    starts a new one", style: QUIET }]);
    surface.text(3, y + 2, [bold("^K"), { text: "    finds threads and commands", style: QUIET }]);
    return { above: 0, below: 0 };
  },
});
