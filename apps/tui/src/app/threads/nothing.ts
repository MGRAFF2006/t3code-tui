/** Stands beside the list in a wide terminal while no thread is open. */
import { bold, quiet, QUIET } from "../../ui/blocks/text.ts";
import { wrap } from "../../ui/text/wrap.ts";
import type { App, Page } from "../types.ts";

/** `enters`: what Enter does in the list, with the whole title that is cut there. */
export const createNothing = (app: App, enters: () => string): Page => ({
  key: "nothing",
  title: () => ({ text: "" }),
  places: () => [],
  hints: () => [],
  status: () => ({ left: [], right: [] }),
  foot: () => [],
  body: (surface) => {
    const y = Math.max(0, Math.floor((surface.height - 3) / 2));
    // It grows upwards, so that the other two stay where they are.
    const lines =
      app.overview().threads.length === 0
        ? []
        : wrap([quiet(enters())], surface.width - 6, { first: [bold("Enter"), { text: " " }] });
    for (const [row, line] of lines.entries())
      surface.text(3, y + 1 - lines.length + row, line.spans);
    surface.text(3, y + 1, [bold("^N"), { text: "    starts a new one", style: QUIET }]);
    surface.text(3, y + 2, [bold("^K"), { text: "    finds threads and commands", style: QUIET }]);
    return { above: 0, below: 0 };
  },
});
