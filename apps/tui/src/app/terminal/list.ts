/** Every shell in every thread: what runs, where, and since when nothing changed. */
import { drawList } from "../../ui/blocks/list-draw.ts";
import {
  type Arranged,
  arrange,
  LIST_START,
  type ListState,
  markKey,
  move,
  page as turnList,
  reconcile,
  scroll,
} from "../../ui/blocks/list.ts";
import { inked, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import type { TerminalRow } from "../../client/areas/terminals/types.ts";
import { age, count } from "../format.ts";
import { wayOut } from "../keys/rules.ts";
import { refused } from "../rights.ts";
import type { App, Page } from "../types.ts";
import { openTerminal } from "./open.ts";
import { askToEnd } from "./end.ts";

const EMPTY: Arranged = { body: [], pinned: [] };
const keyOf = ({ ref, id }: TerminalRow) => `${ref.environmentId}:${ref.threadId}:${id}`;

/** `~/Projects/scoreboard`, or only its end. */
export const shortFolder = (folder: string) => {
  const parts = folder.replace(/^\/(?:home|Users)\/[^/]+/u, "~").split("/");
  return parts.length > 3 ? `…/${parts.slice(-2).join("/")}` : parts.join("/");
};

export interface TerminalListPage extends Page {
  readonly row: () => TerminalRow | null;
  readonly end: () => void;
}

export function createTerminalList(app: App): TerminalListPage {
  let state: ListState = LIST_START;
  let list: Arranged = EMPTY;
  let height = 10;
  const rows = () => app.client.terminals.get().terminals.filter((row) => !row.ended);
  const marked = () => rows().find((row) => keyOf(row) === state.mark) ?? null;
  const set = (next: ListState) => {
    state = next;
    app.redraw();
  };
  const enter = () => {
    const row = marked();
    if (!row || refused(app, row.ref.environmentId, "terminal:operate")) return;
    app.openThread(row.ref);
    openTerminal(app, row.ref, row.id);
  };
  const stop = app.client.terminals.subscribe(() => app.redraw("data"));

  return {
    key: "terminals",
    row: marked,
    end: () => {
      const row = marked();
      if (!row) return;
      askToEnd(
        app,
        row.label,
        row.running,
        () =>
          void app.act(() => app.client.endTerminal(row.ref, row.id), {
            busy: `Closing ${row.label}`,
            say: `${row.label} is closed.`,
          }),
      );
    },
    marked: () => (marked() ? ["terminals"] : []),
    title: () => ({ text: "Terminals" }),
    places: () => ["terminals", "read"],
    hints: () =>
      rows().length === 0
        ? ["page.back"]
        : ["page.step", "page.enter", "terminals.end", "terminals.copy", "app.menu", "page.back"],
    status: () => {
      const all = rows();
      const busy = all.filter((row) => row.running).length;
      return {
        left: busy > 0 ? [quiet(`${count(busy, "command")} running`)] : [],
        right: all.length > 0 ? [quiet(count(all.length, "terminal"))] : [],
      };
    },
    body: (surface, view) => {
      height = surface.height;
      const now = app.clock.now();
      list = arrange(
        rows().map((row) => ({
          kind: "row" as const,
          key: keyOf(row),
          icon: row.running ? icon("running", { bold: true }) : null,
          title: row.label,
          tone: row.running ? ("normal" as const) : ("quiet" as const),
          columns: [
            quiet(app.rowOf(row.ref)?.title ?? ""),
            quiet(shortFolder(row.folder)),
            quiet(age(row.updatedAt, now)),
          ],
        })),
      );
      state = reconcile(state, list, height);
      if (list.body.length === 0) {
        surface.text(
          3,
          1,
          `No terminal is open. ${wayOut(app)} in a thread starts one.`,
          QUIET,
          surface.width - 4,
        );
        return { above: 0, below: 0 };
      }
      const { above } = drawList(surface, {
        list,
        state,
        columns: [{ width: 28 }, { width: 24 }, {}],
        focused: view.active,
        // A shell waits for nobody.
        callingWords: () => "",
        onClick: (key) => {
          app.focusPage();
          state = markKey(state, list, height, key);
          enter();
        },
        onWheel: (by) => set(scroll(state, list, height, by)),
      });
      return { above, below: 0 };
    },
    foot: () => {
      const row = marked();
      if (!row) return [];
      const thread = app.rowOf(row.ref);
      return [
        row.running ? inked("Running", "running") : quiet("At the prompt"),
        { text: `   ${thread?.title ?? "A thread that is not loaded"}` },
        quiet(`   ${row.folder}`),
      ];
    },
    moves: {
      step: (by) => set(move(state, list, height, by)),
      turn: (by) => set(turnList(state, list, height, by)),
      edge: (to) => set(move(state, list, height, to === "start" ? -Infinity : Infinity)),
      enter,
    },
    close: stop,
  };
}
