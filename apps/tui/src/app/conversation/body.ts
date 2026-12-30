/** What an open thread draws: its entries, or why there are none. */
import { paragraph, QUIET } from "../../ui/blocks/text.ts";
import type { OpenThread } from "../../client/types.ts";
import type { Page } from "../types.ts";
import type { Finding } from "./finding.ts";
import type { Place } from "./place.ts";
import type { Desk, MarkedActs } from "./types.ts";
import type { Shown, View } from "./view.ts";

export const LOADING_AFTER_MS = 300;

export function createBody(
  desk: Desk,
  place: Place,
  parts: {
    readonly view: View;
    readonly opened: number;
    readonly shown: () => Shown;
    readonly acts: () => MarkedActs;
    readonly leaveMode: Finding["leaveMode"];
    readonly arrive: () => void;
    readonly hasDock: () => boolean;
  },
): Page["body"] {
  const { app, away, box, find, go, handle, host, reader } = desk;
  const { view, opened, shown, acts, leaveMode, arrive, hasDock } = parts;
  const { clock } = app;
  let searched: OpenThread["entries"] = [];

  return (surface, { focused, small }) => {
    if (app.page().places().includes("list")) place.wentAway = true;
    else arrive();
    const thread = handle.get();
    const { width, height } = surface;
    place.isSmall = small;
    if (thread.entries.length === 0) {
      view.nothingDrawn();
      if (!thread.loading) surface.text(3, 1, "Nothing was said here yet.", QUIET);
      else if (away() && clock.now() - opened >= LOADING_AFTER_MS)
        // Only what was open before is kept on this computer.
        paragraph(
          `This thread is not saved here yet. It comes when ${host()?.label ?? "its machine"} is back.`,
          surface.width - 4,
          { style: QUIET },
        ).forEach((line, index) => surface.line(1 + index, line));
      else if (clock.now() - opened >= LOADING_AFTER_MS) surface.text(3, 1, "Loading", QUIET);
      return { above: 0, below: 0 };
    }
    // One empty row keeps the newest line off the rule below it.
    const room = Math.max(1, height - (small && !hasDock() ? 0 : 1));
    const entriesBefore = searched;
    const seen = view.draw(surface.sub({ x: 0, y: 0, width, height: room }), reader, {
      focused: focused && place.where === "read",
      ...shown(),
      find: box.mode()?.kind === "find" ? { query: find.query(), at: find.at() } : null,
      onMark: (key) => {
        const again = place.where === "read" && reader.marked()?.key === key;
        if (
          place.where !== "read" &&
          box.mode()?.kind !== "queued" &&
          box.mode()?.kind !== "from"
        ) {
          if (box.mode() !== null) leaveMode("read");
          go("read");
        }
        reader.mark(key);
        // The first click only shows where it is, except on what is there to be opened.
        const act = acts().enter;
        if (act && (again || act.words === "open" || act.words === "close")) act.run();
      },
    });
    // What came in is laid out now, so it can be searched.
    searched = thread.entries;
    if (entriesBefore !== searched) clock.later(0, find.update);
    return seen;
  };
}
