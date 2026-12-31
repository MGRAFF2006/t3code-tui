/** What the parts of a review share: the files, what people wrote on their lines, and where the bar stands. */
import type { DiffFile } from "../../client/areas/diffs/types.ts";
import type { GuideExcerpt } from "../../client/areas/guide/types.ts";
import type { PullRequest, PullRequestRef } from "../../client/areas/pulls/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { DiffItem } from "../../ui/text/diff.ts";
import type { Desk } from "../diff/desk.ts";
import { createFiles, type Files } from "../diff/files.ts";
import { clampTop, findMark, goTo, type Place, type Row, TOP } from "../diff/rows.ts";
import { count } from "../format.ts";
import { remembered } from "../remembered.ts";
import type { App } from "../types.ts";
import { byGuide, excerptAt, markOf, type Spot, type Tour } from "./guide-rows.ts";
import type { DiscussedThread } from "./pull-parts.ts";
import { halfComments, type HalfComments } from "./half-comments.ts";
import { createGuideOrder, type GuideOrder } from "./review-guide.ts";
import { type ReviewDrafts, reviewDrafts } from "./review-drafts.ts";
import { groupNotes, type Note, noteKey, placeNotes, withNotes } from "./review-notes.ts";
import { BEHIND, isBehind } from "./submit.ts";

const MINUTE = 60_000;
const CUT = "The forge cut this diff at its size limit. b shows everything in the browser.";
const NONE: ReadonlyArray<never> = [];
const NOWHERE: ReturnType<typeof placeNotes> = new Map();

export interface ReviewStart {
  /** Only the changes of one commit. */
  readonly commit?: { readonly sha: string; readonly subject: string };
  /** A discussion to begin at. */
  readonly at?: DiscussedThread;
  /** In the order of its review guide. */
  readonly byGuide?: boolean;
}

/** The part of the diff page's desk that its search and its actions on files need. */
export type FileDesk = Pick<Desk, "app" | "files" | "rows" | "height" | "place" | "set">;

export interface ReviewDesk extends FileDesk {
  readonly pull: PullRequest;
  readonly drafts: ReviewDrafts;
  readonly half: HalfComments;
  /** The key of the line that is written in now. */
  readonly watchLine: (key: () => string | null) => void;
  readonly commit: ReviewStart["commit"] | null;
  readonly viewed: Set<string>;
  /** null for one commit. */
  readonly order: GuideOrder | null;
  readonly setByGuide: (on: boolean) => void;
  /** What the bar stands at when that is a row of the guide itself. */
  readonly spot: () => Spot | null;
  readonly spotOf: (row: Row) => Spot | null;
  /** The stop the bar is in, from 1. */
  readonly stop: () => number | null;
  /** The files as they stand on the page. */
  readonly inOrder: () => ReadonlyArray<DiffFile>;
  /** Puts the bar on a comment that was begun. false: its line is not in the changes. */
  readonly goToHalf: (key: string) => Promise<boolean>;
  readonly goToExcerpt: (excerpt: GuideExcerpt) => Promise<void>;
  readonly note: () => Note | null;
  readonly item: () => DiffItem | null;
  /** The unfinished comment under the marked line, for an Enter that goes on with it. */
  readonly halfUnder: () => Place["mark"];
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
  { commit, at, byGuide: startsByGuide = false }: ReviewStart,
): ReviewDesk {
  const pull = app.client.pullRequest(ref);
  const drafts = reviewDrafts(app, ref);
  const half = halfComments(app, ref);
  let writes = (): string | null => null;
  const opens = new Map<string, boolean>();
  const viewed = new Set<string>();
  const order = commit ? null : createGuideOrder(app, ref);
  if (startsByGuide) order?.choose(true);
  let changes = 0;
  let place: Place = TOP;
  let width = 80;
  let height = 1;
  let wanted = at ?? null;
  /** Files that were viewed when the page opened. They start folded, once each. */
  let readBefore: Set<string> = new Set();
  const draw = remembered<{ readonly rows: ReadonlyArray<Row>; readonly tour: Tour | null }>();
  let tour: Tour | null = null;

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

  const allNotes = (): ReadonlyArray<Note> =>
    commit
      ? NONE
      : [
          ...(pull.get().details?.discussion ?? []).flatMap((each) =>
            each.kind === "thread" ? [{ kind: "thread" as const, thread: each }] : [],
          ),
          ...drafts.get().comments.map((comment) => ({ kind: "mine" as const, comment })),
          ...half
            .get(writes())
            .map((each) => ({ kind: "mine" as const, comment: each.comment, half: each })),
          ...(order?.shown()?.stops ?? []).flatMap((stop, index) =>
            stop.notes.map((note) => ({
              kind: "guide" as const,
              note: { ...note, mark: markOf(index, note) },
            })),
          ),
        ];
  const group = remembered<ReadonlyMap<string, ReadonlyArray<Note>>>();
  /** By file, because a large change has hundreds of files and as many notes. */
  const notesAt = (path: string): ReadonlyArray<Note> => {
    const by = [pull.get().details?.discussion, drafts.get(), half.get(writes()), order?.shown()];
    return group(by, () => groupNotes(allNotes())).get(path) ?? NONE;
  };
  const isOpen = (note: Note) =>
    opens.get(noteKey(note)) ?? (note.kind === "thread" && !note.thread.resolved);
  const placing = new Map<string, ReturnType<typeof remembered<ReturnType<typeof placeNotes>>>>();
  const notesOf = (id: string): ReturnType<typeof placeNotes> => {
    const file = files.find(id);
    const own = file === null ? NONE : notesAt(file.path);
    if (file === null || own.length === 0) return NOWHERE;
    const items = files.items(id);
    const place = placing.get(id) ?? remembered();
    placing.set(id, place);
    return place([own, items], () => placeNotes(file, items, own));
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
    const guide = order?.shown() ?? null;
    const mayWrite = order?.guide.get().canWrite === true;
    const by = [
      plain,
      pull.get().details?.discussion,
      drafts.get(),
      half.get(writes()),
      changes,
      Math.floor(now / MINUTE),
      width,
      guide,
      mayWrite,
    ];
    const drawn = draw(by, () => {
      const byFile = withNotes(plain, notesOf, { width, now, isOpen }, tag);
      const parts = guide && {
        guide,
        older: mayWrite ? " “Write a review guide” makes a new one." : "",
        rows: byFile,
        files: files.list(),
        itemsOf: files.items,
        width,
      };
      const made = parts && byGuide(parts);
      return { rows: made?.rows ?? byFile, tour: made };
    });
    ({ tour } = drawn);
    return drawn.rows;
  };
  const changed = () => {
    changes += 1;
    app.redraw();
  };

  const spotOf = ({ file }: { readonly file: string }) => tour?.spots.get(file) ?? null;
  const spot = () => (place.mark ? spotOf(place.mark) : null);
  const inOrder = () => {
    rows();
    return tour ? tour.order.flatMap((id) => files.find(id) ?? []) : files.list();
  };
  const setByGuide = (on: boolean) => {
    const now = spot();
    const all = rows();
    const from = place.mark ? findMark(all, place.mark) : 0;
    // From a row of the guide, on to the file that comes after it.
    const file = now && all.slice(from).find((row) => !row.passed && files.find(row.file))?.file;
    if (file) place = { ...place, mark: { file, item: null, comment: null } };
    const first = (rows: ReadonlyArray<Row>) => rows.findIndex((row) => !row.passed);
    const isAtStart = first(all) === from || place.mark === null;
    order?.choose(on);
    const next = rows();
    place =
      isAtStart && on
        ? { ...goTo(place, next, height, first(next)), top: 0 }
        : goTo(place, next, height, findMark(next, place.mark), "top");
    app.redraw();
  };
  const goToHalf = async (key: string): Promise<boolean> => {
    const path = half.get().find((each) => each.key === key)?.comment.path;
    await files.loaded();
    const file = files.list().find((each) => each.path === path);
    if (!file) return false;
    files.setOpen(file.id, true);
    await files.patch(file.id);
    const all = rows();
    const at = all.findIndex(({ file: id, item, comment }) => {
      const note = id === file.id && item !== null && comment !== null && notesOf(id).get(item);
      const mine = note && note[comment!];
      return mine && mine.kind === "mine" && mine.half?.key === key;
    });
    if (at < 0) return false;
    place = goTo(place, all, height, at);
    app.redraw();
    return true;
  };
  const goToExcerpt = async (excerpt: GuideExcerpt) => {
    const file = files.list().find(({ path }) => path === excerpt.path);
    const before = place;
    if (file) {
      files.setOpen(file.id, true);
      if ((await files.patch(file.id)) === null) {
        app.fail(`${file.path} could not be read.`);
        return;
      }
      // Somebody who went on meanwhile is not pulled back.
      if (place.mark !== before.mark) return;
    }
    const item = file ? excerptAt(files.items(file.id), excerpt) : -1;
    const all = rows();
    const row = all.findIndex((each) => each.file === file?.id && each.item === item);
    if (row < 0) {
      app.fail("These lines are not in the changes.");
      return;
    }
    const next = goTo(place, all, height, row);
    place = { ...next, top: clampTop(row - Math.floor(height / 3), all.length, height) };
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
    half,
    watchLine: (key) => {
      writes = key;
    },
    commit: commit ?? null,
    viewed,
    order,
    setByGuide,
    spot,
    spotOf,
    stop: () => {
      if (!tour || !place.mark) return null;
      const known = tour.stopOf.get(place.mark.file);
      if (known !== undefined) return known + 1;
      const at = findMark(tour.rows, place.mark);
      const before = tour.rows.slice(0, at + 1).findLast((row) => {
        const kind = spotOf(row)?.kind;
        return kind === "stop" || kind === "rest";
      });
      const found = before ? spotOf(before) : null;
      return found?.kind === "stop" ? found.stop + 1 : null;
    },
    inOrder,
    goToHalf,
    goToExcerpt,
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
    halfUnder: () => {
      const { mark, from } = place;
      if (!mark || mark.item === null || mark.comment !== null || from !== null) return null;
      const notes = notesOf(mark.file).get(mark.item) ?? [];
      const comment = notes.findIndex((each) => each.kind === "mine" && each.half !== undefined);
      return comment < 0 ? null : { ...mark, comment };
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
      order?.close();
      files.close();
      pull.close();
    },
  };
}
