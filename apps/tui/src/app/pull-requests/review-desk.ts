/** What the parts of a review share: the files, what people wrote on their lines, and where the bar stands. */
import type { PullRequest, PullRequestRef } from "../../client/areas/pulls/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { DiffItem } from "../../ui/text/diff.ts";
import type { Desk } from "../diff/desk.ts";
import { createFiles, type Files } from "../diff/files.ts";
import { clampTop, findMark, goTo, type Place, type Row, TOP } from "../diff/rows.ts";
import { count } from "../format.ts";
import type { App } from "../types.ts";
import type { DiscussedThread } from "./pull-parts.ts";
import { type ReviewDrafts, reviewDrafts } from "./review-drafts.ts";
import { type Note, noteKey, placeNotes, withNotes } from "./review-notes.ts";
import { isBehind } from "./submit.ts";

const MINUTE = 60_000;
const CUT = "The forge cut this diff at its size limit. b shows everything in the browser.";
const BEHIND =
  "New commits came in since you wrote your comments. Look at the changes again before you submit.";
const NONE: ReadonlyArray<never> = [];

export interface ReviewStart {
  /** Only the changes of one commit. */
  readonly commit?: { readonly sha: string; readonly subject: string };
  /** A discussion to begin at. */
  readonly at?: DiscussedThread;
}

/** The part of the diff page's desk that its search and its actions on files need. */
export type FileDesk = Pick<Desk, "app" | "files" | "rows" | "height" | "place" | "set">;

export interface ReviewDesk extends FileDesk {
  readonly pull: PullRequest;
  readonly drafts: ReviewDrafts;
  readonly commit: ReviewStart["commit"] | null;
  readonly viewed: Set<string>;
  readonly note: () => Note | null;
  readonly item: () => DiffItem | null;
  readonly isOpen: (note: Note) => boolean;
  readonly setOpen: (note: Note, open: boolean) => void;
  /** After something changed that the rows show. */
  readonly changed: () => void;
  /** Before a frame of this size: the rows, with the bar on one of them. */
  readonly look: (width: number, height: number) => ReadonlyArray<Row>;
  readonly close: () => void;
}

export function createReviewDesk(
  app: App,
  ref: PullRequestRef,
  { commit, at }: ReviewStart,
): ReviewDesk {
  const pull = app.client.pullRequest(ref);
  const drafts = reviewDrafts(app, ref);
  const opens = new Map<string, boolean>();
  const viewed = new Set<string>();
  let changes = 0;
  let place: Place = TOP;
  let width = 80;
  let height = 1;
  let wanted = at ?? null;
  /** Files that were viewed when the page opened. They start folded, once each. */
  let readBefore: Set<string> = new Set();
  let drawn: { readonly by: ReadonlyArray<unknown>; readonly rows: ReadonlyArray<Row> } | null =
    null;

  // The diff page's own files, fed with the changes of the pull request instead of those of a thread.
  const files: Files = createFiles(
    {
      ...app,
      client: { ...app.client, diff: () => app.client.pullRequestDiff(ref, commit?.sha) },
    },
    { environmentId: ref.environmentId, threadId: "" as ThreadRef["threadId"] },
    { kind: "pull request", number: ref.number },
    {
      comments: () => NONE,
      isOut: () => false,
      repository: () => null,
      notes: () => {
        const { truncated, problem, files: all } = files.state();
        return [
          ...(commit === undefined && isBehind(pull, drafts) ? [BEHIND] : []),
          ...(problem !== null && all.length > 0 ? [problem] : []),
          ...(truncated ? [CUT] : []),
        ];
      },
      older: () => true,
      moved: (id, to) => {
        const { mark } = place;
        if (mark?.file === id && mark.item !== null)
          place = { ...place, mark: { ...mark, item: to(mark.item), comment: null } };
      },
    },
  );

  const notes = (): ReadonlyArray<Note> =>
    commit
      ? NONE
      : [
          ...(pull.get().details?.discussion ?? []).flatMap((each) =>
            each.kind === "thread" ? [{ kind: "thread" as const, thread: each }] : [],
          ),
          ...drafts.get().comments.map((comment) => ({ kind: "mine" as const, comment })),
        ];
  const isOpen = (note: Note) =>
    opens.get(noteKey(note)) ?? (note.kind === "thread" && !note.thread.resolved);
  const notesOf = (id: string): ReadonlyMap<number, ReadonlyArray<Note>> => {
    const file = files.find(id);
    return file === null ? new Map() : placeNotes(file, files.items(id), notes());
  };
  /** What the row of a file says besides its name. */
  const tag = (id: string) => {
    const file = files.find(id);
    const mine = drafts.get().comments.filter(({ path }) => path === file?.path).length;
    return [
      mine > 0 && !files.isOpen(id) ? count(mine, "comment") : "",
      file && viewed.has(file.path) ? "viewed" : "",
    ]
      .filter(Boolean)
      .join(", ");
  };
  const rows = (): ReadonlyArray<Row> => {
    const plain = files.rows(width);
    const now = app.clock.now();
    const by = [
      plain,
      pull.get().details?.discussion,
      drafts.get(),
      changes,
      Math.floor(now / MINUTE),
      width,
    ];
    if (!drawn || by.some((value, index) => value !== drawn!.by[index]))
      drawn = { by, rows: withNotes(plain, notesOf, { width, now, isOpen }, tag) };
    return drawn.rows;
  };
  const changed = () => {
    changes += 1;
    app.redraw();
  };

  /** The discussion the page was opened for, as soon as its file is there. */
  const goToWanted = (all: ReadonlyArray<Row>) => {
    const file = wanted && files.list().find(({ path }) => path === wanted!.path);
    if (!wanted || !file) return;
    if (!files.isOpen(file.id)) files.setOpen(file.id, true);
    if (files.items(file.id).length === 0) return;
    const placed = notesOf(file.id);
    const isWanted = ({ file: id, item, comment }: Row) => {
      const note =
        id === file.id && item !== null && comment !== null && placed.get(item)?.[comment];
      return note && note.kind === "thread" && note.thread.id === wanted!.id;
    };
    const row = all.findIndex(isWanted);
    const heading = all.findIndex((each) => each.file === file.id && !each.passed);
    place = goTo(place, all, height, row >= 0 ? row : heading);
    if (row < 0) app.whenQuiet("Its line is not part of the changes any more.");
    wanted = null;
  };
  /** The mark can lose its row: a file was folded, a comment removed. */
  const keepMark = (all: ReadonlyArray<Row>) => {
    if (findMark(all, place.mark) >= 0) return;
    const { mark } = place;
    const first = (test: (row: Row) => boolean) => all.find((row) => !row.passed && test(row));
    const row =
      first((each) => each.file === mark?.file && each.item === mark.item) ??
      first((each) => each.file === mark?.file) ??
      first(() => true);
    place = {
      ...place,
      from: null,
      mark: row ? { file: row.file, item: row.item, comment: null } : null,
    };
  };

  const readViewed = () => {
    if (commit !== undefined) return;
    void pull.viewed().then((found) => {
      if (!found.ok) return;
      viewed.clear();
      for (const path of found.paths) viewed.add(path);
      readBefore = new Set(found.paths);
      changed();
    });
  };
  readViewed();
  let head = pull.get().details?.headSha ?? null;
  const stop = pull.subscribe(() => {
    const now = pull.get().details?.headSha ?? null;
    // One commit stays what it was. All changes together do not when somebody pushes.
    if (commit === undefined && head !== null && now !== null && now !== head) {
      files.refresh();
      // A file that changed since is not viewed any more.
      readViewed();
      app.whenQuiet("New commits came in. These are the changes with them.");
    }
    head = now ?? head;
    app.redraw("data");
  });

  return {
    app,
    pull,
    drafts,
    commit: commit ?? null,
    viewed,
    files: () => files,
    rows,
    height: () => height,
    place: () => place,
    set: (next) => {
      place = next;
      app.redraw();
    },
    note: () => {
      const { mark } = place;
      if (!mark || mark.item === null || mark.comment === null) return null;
      return notesOf(mark.file).get(mark.item)?.[mark.comment] ?? null;
    },
    item: () => {
      const { mark } = place;
      return mark?.item == null ? null : files.item(mark.file, mark.item);
    },
    isOpen,
    setOpen: (note, open) => {
      opens.set(noteKey(note), open);
      changed();
    },
    changed,
    look: (columns, lines) => {
      width = columns;
      height = lines;
      if (readBefore.size > 0)
        for (const { id, path } of files.list())
          if (readBefore.delete(path)) files.setOpen(id, false);
      goToWanted(rows());
      const all = rows();
      keepMark(all);
      place = { ...place, top: clampTop(place.top, all.length, height) };
      return all;
    },
    close: () => {
      stop();
      files.close();
      pull.close();
    },
  };
}
