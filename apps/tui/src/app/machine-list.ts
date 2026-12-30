/** A list of what the connected machines have. With several machines each has a heading. */
import type { Host } from "../client/types.ts";
import { drawList } from "../ui/blocks/list-draw.ts";
import {
  type Arranged,
  arrange,
  type Item,
  LIST_START,
  type ListState,
  markKey,
  move,
  page as turnList,
  reconcile,
  scroll,
} from "../ui/blocks/list.ts";
import { paragraph, QUIET } from "../ui/blocks/text.ts";
import type { App, Moves, Page } from "./types.ts";

export interface MachineList {
  readonly hosts: () => ReadonlyArray<Host>;
  readonly mark: () => string | null;
  /** Marks a row as soon as it is there. */
  readonly show: (key: string) => void;
  /** The machine for the title, when there is only one. */
  readonly where: () => { readonly where?: string };
  readonly body: Page["body"];
  readonly moves: Moves;
}

export function createMachineList(
  app: App,
  options: {
    readonly entries: (host: Host) => {
      /** Why there are no rows, or what is wrong with them. */
      readonly words: string | null;
      readonly items: ReadonlyArray<Item>;
    };
    /** Below all of them. */
    readonly last?: Item;
    readonly enter: () => void;
  },
): MachineList {
  let state: ListState = LIST_START;
  let list: Arranged = { body: [], pinned: [] };
  let height = 10;
  let wanted: string | null = null;
  /** Until somebody moves, the bar is on the first row, also when rows come in above it. */
  let moved = false;

  const hosts = () => app.overview().hosts.filter(({ phase }) => phase === "connected");
  const set = (next: ListState) => {
    moved = true;
    state = next;
    app.redraw();
  };
  const items = (): ReadonlyArray<Item> => {
    const several = hosts().length > 1;
    const all = hosts().flatMap((host): ReadonlyArray<Item> => {
      const { words, items: own } = options.entries(host);
      const text = [several || words === null ? host.label : null, words]
        .filter((each) => each !== null)
        .join(": ");
      return [...(several || words !== null ? [{ kind: "heading" as const, text }] : []), ...own];
    });
    return hosts().length > 0 && options.last ? [...all, options.last] : all;
  };

  return {
    hosts,
    mark: () => state.mark,
    show: (key) => {
      wanted = key;
      moved = true;
      app.redraw();
    },
    where: () => {
      const [only, ...others] = hosts();
      return only && others.length === 0 ? { where: only.label } : {};
    },
    body: (surface, view) => {
      height = surface.height;
      const shown = items();
      // Without a row there is room for the whole reason.
      if (shown.length > 0 && shown.every(({ kind }) => kind === "heading")) {
        shown
          .flatMap((item) =>
            item.kind === "heading" ? paragraph(item.text, surface.width, { style: QUIET }) : [],
          )
          .slice(0, surface.height)
          .forEach((line, y) => surface.line(y, line));
        list = arrange([]);
        return { above: 0, below: 0 };
      }
      list = arrange(shown);
      state = reconcile(moved ? state : LIST_START, list, height);
      if (wanted !== null) {
        state = markKey(state, list, height, wanted);
        if (state.mark === wanted) wanted = null;
      }
      if (list.body.length === 0) {
        const words = hosts().length === 0 ? "No machine is connected." : "Nothing here yet.";
        surface.text(3, 1, words, QUIET, surface.width - 4);
        return { above: 0, below: 0 };
      }
      const { above } = drawList(surface, {
        list,
        state,
        columns: [{}, {}],
        focused: view.active,
        callingWords: () => "",
        onClick: (clicked) => {
          app.focusPage();
          const again = state.mark === clicked;
          set(markKey(state, list, height, clicked));
          if (again) options.enter();
        },
        onWheel: (by) => set(scroll(state, list, height, by)),
      });
      return { above, below: 0 };
    },
    moves: {
      step: (by) => set(move(state, list, height, by)),
      turn: (by) => set(turnList(state, list, height, by)),
      edge: (to) => set(move(state, list, height, to === "start" ? -Infinity : Infinity)),
      enter: options.enter,
    },
  };
}
