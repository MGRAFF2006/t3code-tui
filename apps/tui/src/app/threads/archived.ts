/** Archived threads: out of the list and the search until somebody brings them back. */
import type { ArchivedThread } from "../../client/areas/manage/types.ts";
import { quiet } from "../../ui/blocks/text.ts";
import { shorten } from "../../ui/text/cells.ts";
import { createFilter } from "../filter.ts";
import { age, count } from "../format.ts";
import { createList } from "../list.ts";
import { needing } from "../rights.ts";
import { OPEN_ALREADY } from "../open-already.ts";
import type { Action, App, Page } from "../types.ts";

/** Cells for the project and its machine. */
const PROJECT = 32;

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
  const filter = createFilter(app, "Title, project, machine or branch");
  const { query } = filter;
  const shown = () =>
    archived
      .get()
      .threads.filter(({ title, projectTitle, hostLabel, branch }) =>
        filter.fits(`${title} ${projectTitle} ${hostLabel} ${branch ?? ""}`),
      );
  const marked = () => archived.get().threads.find(({ key }) => key === list.mark()) ?? null;
  const list = createList(app, {
    id: "archived",
    query,
    items: () => {
      const now = app.clock.now();
      const several = app.overview().hosts.length > 1;
      return shown().map(({ key, title, projectTitle, hostLabel, archivedAt }) => ({
        kind: "row",
        key,
        icon: null,
        title: title || "Untitled",
        tone: "quiet",
        columns: [
          quiet(shorten(several ? `${projectTitle} @${hostLabel}` : projectTitle, PROJECT)),
          quiet(age(archivedAt, now)),
        ],
      }));
    },
    empty: () => {
      const { loading, problem } = archived.get();
      if (problem !== null) return problem;
      if (loading) return "Loading";
      return query() === ""
        ? "Nothing is archived. m on a thread has “Archive thread”."
        : "No archived thread matches.";
    },
    atOnce: () => true,
    enter: () => {
      const thread = marked();
      filter.settle();
      if (thread) restore(app, thread);
    },
  });
  return {
    key: "archived",
    archived: marked,
    title: () => ({ text: "Archived threads" }),
    places: () => ["archived", "read"],
    marked: () => (marked() ? ["archived"] : []),
    hints: () =>
      filter.typing()
        ? filter.hints("bring back")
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
    line: filter.line,
    body: list.body,
    foot: () => {
      const thread = marked();
      return thread
        ? [{ text: thread.projectTitle }, quiet(thread.branch ? `   ${thread.branch}` : "")]
        : [];
    },
    get moves() {
      return { ...list.moves, ...filter.moves() };
    },
    back: filter.back,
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
