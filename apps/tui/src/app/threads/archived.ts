/** Archived threads: out of the list and the search until somebody brings them back. */
import type { ArchivedThread } from "../../client/areas/manage/types.ts";
import { lineAgain, type LineState, lineText } from "../../ui/blocks/line.ts";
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
import { paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { shorten } from "../../ui/text/cells.ts";
import { age, count } from "../format.ts";
import { needing } from "../rights.ts";
import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App, Page } from "../types.ts";

/** Cells for the project and its machine. */
const PROJECT = 32;
const EMPTY: Arranged = { body: [], pinned: [] };

interface ArchivedPage extends Page {
  readonly archived: () => ArchivedThread | null;
}

function restore(app: App, { ref, title }: ArchivedThread): void {
  void app.act(() => app.client.unarchiveThread(ref), {
    say: `${title} is back in the list. ^Z undoes`,
    undo: () => app.client.archiveThread(ref),
  });
}

function createArchived(app: App): ArchivedPage {
  const archived = app.client.archivedThreads();
  const stop = archived.subscribe(() => app.redraw("data"));
  let state: ListState = LIST_START;
  let list: Arranged = EMPTY;
  let height = 10;
  let filter: LineState | null = null;
  let typing = false;
  const query = () => (filter ? lineText(filter).trim().toLowerCase() : "");
  const shown = () => {
    const words = query().split(/\s+/u).filter(Boolean);
    return archived.get().threads.filter((thread) => {
      const text =
        `${thread.title} ${thread.projectTitle} ${thread.hostLabel} ${thread.branch ?? ""}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  };
  const marked = () => archived.get().threads.find(({ key }) => key === state.mark) ?? null;
  const set = (next: ListState) => {
    state = next;
    app.redraw();
  };
  const enter = () => {
    const thread = marked();
    typing = false;
    if (thread) restore(app, thread);
  };
  return {
    key: "archived",
    archived: marked,
    title: () => ({ text: "Archived threads" }),
    places: () => ["archived", "read"],
    marked: () => (marked() ? ["archived"] : []),
    hints: () =>
      typing
        ? [
            { id: "page.enter", label: "bring back" },
            { id: "page.other", label: "keep the filter" },
            { keys: "↑↓", label: "move" },
            { id: "page.back", label: "clear" },
          ]
        : [
            "page.step",
            ...(marked() ? [{ id: "page.enter", label: "bring back" }, "archived.delete"] : []),
            "page.filter",
            "page.back",
          ],
    status: () => {
      const all = archived.get().threads.length;
      return {
        left: query() === "" ? [] : [quiet("Filter "), { text: query() }],
        right:
          all === 0
            ? []
            : [quiet(query() === "" ? count(all, "thread") : `${shown().length} of ${all}`)],
      };
    },
    line: () =>
      typing && filter
        ? {
            state: filter,
            placeholder: "Title, project, machine or branch",
            focused: true,
            change: (next) => {
              const before = query();
              filter = next;
              if (before !== query()) state = LIST_START;
            },
            focus: () => {},
          }
        : null,
    body: (surface, view) => {
      height = surface.height;
      const now = app.clock.now();
      const several = app.overview().hosts.length > 1;
      list = arrange(
        shown().map((thread) => ({
          kind: "row" as const,
          key: thread.key,
          icon: null,
          title: thread.title || "Untitled",
          tone: "quiet" as const,
          columns: [
            quiet(
              shorten(
                several ? `${thread.projectTitle} @${thread.hostLabel}` : thread.projectTitle,
                PROJECT,
              ),
            ),
            quiet(age(thread.archivedAt, now)),
          ],
        })),
      );
      state = reconcile(state, list, height);
      if (list.body.length === 0) {
        const { loading, problem } = archived.get();
        const words =
          problem ??
          (loading
            ? "Loading"
            : query() === ""
              ? "Nothing is archived. m on a thread has “Archive thread”."
              : "No archived thread matches.");
        for (const [row, line] of paragraph(words, surface.width, { style: QUIET }).entries())
          surface.line(row + 1, line);
        return { above: 0, below: 0 };
      }
      const { above } = drawList(surface, {
        list,
        state,
        columns: [{}, {}],
        focused: view.active,
        callingWords: () => "",
        onClick: (key) => {
          app.focusPage();
          set(markKey(state, list, height, key));
        },
        onWheel: (by) => set(scroll(state, list, height, by)),
      });
      return { above, below: 0 };
    },
    foot: () => {
      const thread = marked();
      return thread
        ? [{ text: thread.projectTitle }, quiet(thread.branch ? `   ${thread.branch}` : "")]
        : [];
    },
    moves: {
      step: (by) => set(move(state, list, height, by)),
      turn: (by) => set(turnList(state, list, height, by)),
      edge: (to) => set(move(state, list, height, to === "start" ? -Infinity : Infinity)),
      enter,
      other: () => {
        typing = !typing && filter !== null;
        app.redraw();
      },
      filter: () => {
        filter = lineAgain(filter);
        typing = true;
        app.redraw();
      },
    },
    back: () => {
      if (filter === null) return false;
      filter = null;
      typing = false;
      return true;
    },
    close: () => {
      stop();
      archived.close();
    },
  };
}

const pageOf = (app: App): ArchivedPage | null => {
  const page = app.page();
  return page.places().includes("archived") ? (page as ArchivedPage) : null;
};
const archivedOf = (app: App) => pageOf(app)?.archived() ?? null;

export const archivedActions: ReadonlyArray<Action> = needing(
  {
    "archived.restore": "orchestration:operate",
    "archived.delete": "orchestration:operate",
  },
  [
    {
      id: "page.archived",
      name: "Archived threads",
      terms: ["archive", "restore", "unarchive"],
      when: (app) => pageOf(app) === null || OPEN_ALREADY,
      run: (app) => app.push(createArchived(app)),
    },
    {
      id: "archived.restore",
      name: "Bring back",
      terms: ["unarchive", "restore"],
      on: "archived",
      when: (app) => archivedOf(app) !== null,
      run: (app) => {
        const thread = archivedOf(app);
        if (thread) restore(app, thread);
      },
    },
    {
      id: "archived.delete",
      name: "Delete thread",
      danger: true,
      keys: ["x"],
      where: ["archived"],
      on: "archived",
      hint: "delete",
      help: "delete for good",
      when: (app) => archivedOf(app) !== null,
      run: (app) => {
        const thread = archivedOf(app);
        if (!thread) return;
        app.open({
          kind: "choose",
          title: `Delete ${thread.title}?`,
          text: "The conversation is gone for good. Files and branches stay.",
          answers: [
            {
              key: "y",
              label: "Delete it",
              run: () =>
                void app.act(() => app.client.deleteThread(thread.ref), { say: "Deleted." }),
            },
            { key: "n", label: "Keep it", run: () => {} },
          ],
        });
      },
    },
  ],
  (app) => pageOf(app)?.archived()?.ref.environmentId,
);
