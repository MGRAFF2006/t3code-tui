/** What belongs to a thread: pull requests, issues, other threads, shells, and what it runs with. */
import type { DevServer } from "../../client/areas/previews/types.ts";
import type { OpenThread, ThreadRow } from "../../client/types.ts";
import { padded, QUIET } from "../../ui/blocks/text.ts";
import { openHere } from "../browser/page.ts";
import { projectOf } from "../new-thread/project.ts";
import { openIssue } from "../pull-requests/issue-page.ts";
import { followPull } from "../pull-requests/pull-page.ts";
import { shortFolder } from "../terminal/list.ts";
import { openTerminal } from "../terminal/open.ts";
import type { Action, App, PickRow } from "../types.ts";
import { exportThread } from "./export.ts";

const NAMES = 15;
interface Detail {
  readonly group: string;
  readonly key: string;
  readonly title: string;
  readonly note?: string;
  readonly right?: string;
  readonly enter: string;
  readonly run: () => void;
}

function detailsOf(
  app: App,
  row: ThreadRow,
  thread: OpenThread,
  servers: ReadonlyArray<DevServer>,
): ReadonlyArray<Detail> {
  const { ref } = row;
  const threadDetail = (group: string, other: ThreadRow | null, key: string): Detail[] =>
    other
      ? [
          {
            group,
            key: `${key}:${other.key}`,
            title: other.title,
            note: other.projectTitle,
            enter: "open",
            run: () => app.openThread(other.ref),
          },
        ]
      : [];
  const copied = (group: string, value: string | null, shown = value): Detail[] =>
    value === null || shown === null
      ? []
      : [{ group, key: group, title: shown, enter: "copy", run: () => app.copy(value, group) }];
  const forks = app
    .overview()
    .threads.filter(
      ({ forkedFrom }) =>
        forkedFrom?.threadId === ref.threadId && forkedFrom.environmentId === ref.environmentId,
    );
  const shells = app.client.terminals
    .get()
    .terminals.filter(
      (each) =>
        !each.ended &&
        each.ref.threadId === ref.threadId &&
        each.ref.environmentId === ref.environmentId,
    );
  const used = thread.contextUsedPercent;
  return [
    ...thread.pullRequests.map((pull) => ({
      group: "Pull requests",
      key: pull.key,
      title: pull.title,
      right: pull.draft ? "draft" : pull.state,
      enter: "open",
      run: () => followPull(app, pull.ref, pull.url),
    })),
    ...thread.issues.map((issue) => ({
      group: "Issues",
      key: issue.key,
      title: `${issue.number} ${issue.title}`,
      enter: "open",
      run: () => void openIssue(app, issue.ref),
    })),
    ...threadDetail("Forked from", row.forkedFrom && app.rowOf(row.forkedFrom), "from"),
    ...threadDetail("Belongs to", thread.parent && app.rowOf(thread.parent.ref), "parent"),
    ...forks.flatMap((fork) => threadDetail("Forks", fork, "fork")),
    ...shells.map((shell) => ({
      group: "Terminals",
      key: `shell:${shell.id}`,
      title: shell.label,
      right: shell.running ? "running" : "at the prompt",
      enter: "open",
      run: () => {
        app.openThread(ref);
        openTerminal(app, ref, shell.id);
      },
    })),
    ...servers
      .filter(({ mine }) => mine)
      .map(({ port, name, url }) => ({
        group: "Servers",
        key: `server:${port}`,
        title: name ?? "A program",
        right: `port ${port}`,
        enter: "open",
        run: () => void openHere(app, ref, url),
      })),
    ...copied("Model", row.modelLabel),
    ...copied("Context", used === null ? null : `${Math.round(used)} % used`),
    ...copied("Branch", row.branch),
    ...copied(
      "Folder",
      row.worktree ?? projectOf(app, row)?.path ?? null,
      shortFolder(row.worktree ?? projectOf(app, row)?.path ?? ""),
    ),
    ...copied("Tags", row.tags.length === 0 ? null : row.tags.join(", ")),
    ...copied("Group", row.group?.name ?? null),
    ...copied("Link", row.link),
    ...copied("Thread ID", ref.threadId),
  ];
}

function openDetails(app: App, row: ThreadRow): void {
  const handle = app.client.open(row.ref);
  const previews = app.client.previews(row.ref);
  const stops = [handle, previews].map((each) => each.subscribe(() => app.redraw("data")));
  app.open({
    kind: "pick",
    title: `Details of ${row.title}`,
    placeholder: "Type to filter",
    long: true,
    rows: (query) => {
      const typed = query.trim().toLowerCase();
      let group = "";
      return detailsOf(app, app.rowOf(row.ref) ?? row, handle.get(), previews.get().servers)
        .filter((each) => `${each.group} ${each.title}`.toLowerCase().includes(typed))
        .map(({ group: name, ...each }): PickRow => {
          const first = name !== group;
          group = name;
          return {
            ...each,
            before: [{ text: padded(first ? name : "", NAMES), style: QUIET }],
          };
        });
    },
    closed: () => {
      for (const stop of stops) stop();
      previews.close();
      handle.close();
    },
  });
}

export const detailActions: ReadonlyArray<Action> = [
  {
    id: "thread.details",
    name: "Thread details",
    terms: ["pull requests", "issues", "linked", "context", "forks", "info"],
    on: "thread",
    when: (app) => app.target() !== null,
    run: (app) => {
      const row = app.target();
      if (row) openDetails(app, row);
    },
  },
  {
    id: "thread.export",
    name: "Export as Markdown",
    terms: ["save", "download", "file"],
    on: "thread",
    when: (app) => app.target() !== null,
    run: (app) => {
      const row = app.target();
      if (row) void exportThread(app, row);
    },
  },
];
