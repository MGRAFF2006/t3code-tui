/** The changes of a thread: files, their lines, and comments on them. Uncommitted ones can be committed from here. */
import type { Commit, DiffFile, DiffSource } from "../../client/areas/diffs/types.ts";
import type { Repository } from "../../client/areas/repositories/types.ts";
import type { Place as Folder } from "../../client/place.ts";
import type { ThreadRef } from "../../client/types.ts";
import { createLine } from "../../ui/blocks/line.ts";
import { bold, inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import type { Span, Surface } from "../../ui/types.ts";
import { count } from "../format.ts";
import { openRepository, progress } from "../git/repository.ts";
import { remembered } from "../remembered.ts";
import type { App, HintEntry, Page, PageView, Status } from "../types.ts";
import { type Acts, createActs } from "./acts.ts";
import { begunComments, isBegun } from "./begun.ts";
import { goToBegun } from "./begun-list.ts";
import { type Comment, readComments } from "./comments.ts";
import { begunUnder, commentAt, type Desk, fileAt, goToFile, indexAt, rangeAt } from "./desk.ts";
import { createFiles, type Files } from "./files.ts";
import { marked } from "./find.ts";
import { itemOf, keepPlace, type KeptPlace } from "./kept.ts";
import {
  clampTop,
  findMark,
  goTo,
  type Place,
  type Row,
  scroll,
  seek,
  step,
  TOP,
  turn,
} from "./rows.ts";
import { createSearch } from "./search.ts";
import { sourceTitle, turnsOf } from "./sources.ts";
import { placeName } from "../place-name.ts";
import { titleEnd, wordsForNothing } from "./words.ts";
import { createWriting, type Writing } from "./writing.ts";

const WHEEL_ROWS = 3;
const LOADING_AFTER_MS = 300;
const EMPTY_LINE = createLine();
const CUT = "The server cut this diff at its size limit. Some files or lines may be missing.";

export interface DiffPage extends Page {
  readonly thread: () => ThreadRef;
  /** The thread, with the repository the page is about when that is not its own folder. */
  readonly where: Folder;
  readonly source: () => DiffSource;
  readonly show: (source: DiffSource) => void;
  readonly repository: Desk["repository"];
  readonly draft: Desk["handle"]["draft"];
  /** What the bar stands at. */
  readonly file: () => DiffFile | null;
  readonly comment: () => Comment | null;
  /** Goes on with a comment that was begun. false: its lines are not in these changes. */
  readonly goToBegun: (name: string) => Promise<boolean>;
  /** Files that go into the commit. null: all of them. */
  readonly included: () => ReadonlyArray<string> | null;
  readonly isOut: (file: DiffFile) => boolean;
  /** The folder is no repository itself, but there are some in it. */
  readonly several: () => boolean;
  /** Files that go into the commit, and all of them, as they stand on the page. */
  readonly counts: () => { readonly going: number; readonly all: number };
  /** What was left out is what is left now, and may well go into the next one. */
  readonly committed: () => void;
  readonly writing: Pick<Writing, "begin" | "edit" | "remove">;
  readonly act: Acts;
  /** After a setting of the display changed. */
  readonly again: () => void;
}

const repositoryOf = (source: DiffSource) =>
  "repository" in source ? source.repository : undefined;

export const diffKey = (ref: ThreadRef) => `diff:${ref.environmentId}:${ref.threadId}`;

export function createDiffPage(
  app: App,
  ref: ThreadRef,
  start: DiffSource | null,
  back: KeptPlace | null = null,
): DiffPage {
  const { client, clock } = app;
  const handle = client.open(ref);
  /** Another repository the thread works in. Its changes and commits have a page of their own. */
  const begin = start ?? back?.source ?? null;
  const folder = begin && "repository" in begin ? begin.repository : undefined;
  const where = folder === undefined ? ref : { ...ref, repository: folder };
  const repository = openRepository(app, where);
  const opened = clock.now();
  let source: DiffSource = begin ?? { kind: "working" };
  /** Until its file is there, or until somebody goes somewhere else. */
  let wanted = back;
  /** Without a wish the last turn is shown, as soon as it is known which one that is. */
  let undecided = start === null;
  let commits: ReadonlyArray<Commit> = [];
  let withoutCommits = "Loading commits";
  let others: ReadonlyArray<Repository> = [];
  let only: string | null = back?.only ?? null;
  let place: Place = TOP;
  let width = 80;
  let height = 1;
  /** The rows of the last frame. */
  let rows: ReadonlyArray<Row> = [];
  let read: { readonly text: string; readonly comments: ReadonlyArray<Comment> } = {
    text: "",
    comments: [],
  };
  const out = new Set<string>();

  const comments = () => {
    const text = handle.draft.get();
    if (text !== read.text) read = { text, comments: readComments(text) };
    return read.comments;
  };
  const begun = begunComments(app, ref, `diff:${folder ?? ""}`);
  const shown = remembered<ReadonlyArray<Comment>>();
  const working = () => source.kind === "working";
  const isOut = (file: DiffFile) => working() && out.has(file.path);

  const load = (): Files =>
    createFiles(app, ref, source, {
      comments: () =>
        shown([comments(), begun.get(writing.name())], () => [
          ...comments(),
          ...begun.get(writing.name()),
        ]),
      isOut,
      repository: () => only,
      notes: () => {
        const { truncated, problem, files: all } = files.state();
        return [
          ...(problem !== null && all.length > 0 ? [problem] : []),
          ...(truncated ? [CUT] : []),
        ];
      },
      older: () => {
        if (source.kind === "commit") return true;
        return source.kind === "turn" && turnsOf(handle.get()).at(-1)?.runId !== source.runId;
      },
      moved: (id, to) => {
        const { mark } = place;
        if (mark?.file !== id || mark.item === null) return;
        const before = findMark(rows, mark);
        const next = { ...mark, item: to(mark.item), comment: null };
        rows = files.rows(width);
        const now = findMark(rows, next);
        // The marked line stays where it is on the screen.
        const by = before < 0 || now < 0 ? 0 : now - before;
        place = { mark: next, from: null, top: place.top + by };
      },
    });
  let files = load();
  const restart = (next: DiffSource) => {
    undecided = false;
    source = next;
    writing.leave();
    search.leave();
    files.close();
    files = load();
    app.redraw();
  };

  const loadCommits = () => {
    void client.commits(where).then((found) => {
      if (found.ok) commits = found.commits;
      withoutCommits = found.ok ? "No commits on this branch" : found.message;
      app.redraw("data");
    });
  };
  const desk: Desk = {
    app,
    ref,
    handle,
    repository,
    source: () => source,
    show: (next) => {
      if (next.kind !== "turn" && next.kind !== "thread" && repositoryOf(next) !== folder) {
        app.push(createDiffPage(app, ref, next));
        return;
      }
      only = null;
      wanted = null;
      place = TOP;
      restart(next);
    },
    commits: () => commits,
    withoutCommits: () => withoutCommits,
    folder,
    others: () => others,
    files: () => files,
    comments,
    begun,
    place: () => place,
    set: (next) => {
      wanted = null;
      place = next;
      app.redraw();
    },
    height: () => height,
    rows: () => (rows = files.rows(width)),
    only: () => only,
    setOnly: (name) => {
      only = name;
    },
    out,
    loadCommits,
    again: () => {
      const { mark } = place;
      place = { ...TOP, mark: mark && { file: mark.file, item: null, comment: null } };
      restart(source);
    },
  };
  void client.repositories(ref).then((found) => {
    if (found.ok) others = found.repositories.filter(({ state }) => state === "repository");
    app.redraw("data");
  });
  const writing = createWriting(desk);
  const search = createSearch(desk);
  const act = createActs(desk);
  loadCommits();

  const decide = () => {
    const thread = handle.get();
    if (!undecided || (thread.loading && thread.entries.length === 0)) return;
    const last = turnsOf(thread).at(-1);
    const git = repository.state();
    if (!last && git.loading) return;
    const wasUncommitted = back?.source.kind === "working";
    if (wasUncommitted && git.loading) return;
    undecided = false;
    // What was uncommitted then can be in a commit now.
    const isGone = wasUncommitted && git.repository && git.files.length === 0;
    if (back && !isGone && back.lastRun === (last?.runId ?? null)) return;
    if (last) desk.show({ kind: "turn", runId: last.runId });
    // A folder with several repositories in it is none itself. Only its threads know what changed in them.
    else if (!git.repository && thread.entries.length > 0) desk.show({ kind: "thread" });
  };
  let wasRunning = handle.get().running;
  const watchThread = () => {
    decide();
    const { running } = handle.get();
    if (wasRunning && !running) {
      // A turn's own changes and a commit stay what they were. Everything else may have moved on.
      if (source.kind !== "turn" && source.kind !== "commit") files.refresh();
      loadCommits();
    }
    wasRunning = running;
    app.redraw("data");
  };
  const nameOf = () => {
    const name = others.find((each) => each.folder === folder)?.name;
    return name === undefined || repositoryOf(source) === undefined ? "" : ` in ${name}`;
  };
  let known = "";
  const watchGit = () => {
    const { files: all, branch, ahead, loading } = repository.state();
    const next = loading ? "" : JSON.stringify([all, branch, ahead]);
    if (known !== "" && next !== "" && next !== known) {
      if (source.kind === "working" || source.kind === "branch") files.refresh();
      loadCommits();
    }
    if (next !== "") known = next;
    decide();
    app.redraw("data");
  };
  const phase = () =>
    app.overview().hosts.find((host) => host.environmentId === ref.environmentId)?.phase;
  let wasConnected = phase() === "connected";
  const watchHost = () => {
    const isConnected = phase() === "connected";
    if (isConnected && !wasConnected) act.refresh();
    wasConnected = isConnected;
  };
  const stops = [
    client.overview.subscribe(watchHost),
    handle.subscribe(watchThread),
    handle.draft.subscribe(() => app.redraw("data")),
    begun.subscribe(() => app.redraw("data")),
    repository.subscribe(watchGit),
    clock.later(LOADING_AFTER_MS, () => app.redraw("data")),
  ];
  watchGit();
  decide();

  const included = (): ReadonlyArray<string> | null => {
    const all = files.state().files;
    if (!all.some((file) => out.has(file.path))) return null;
    // Git names a new folder as a whole. When a file in it stays out, the others are named one by one.
    return repository.state().files.flatMap(({ path }) => {
      if (!path.endsWith("/")) return out.has(path) ? [] : [path];
      const inside = all.filter((file) => file.path.startsWith(path)).map((file) => file.path);
      const left = inside.filter((file) => !out.has(file));
      return left.length === inside.length ? [path] : left;
    });
  };

  const typing = () => writing.line() ?? search.line();
  const belongsTo = () => {
    const row = app.rowOf(ref);
    return row === null ? [] : [quiet(`   ${row.title}   ${placeName(app, row)}`)];
  };
  const leaveLine = () => {
    writing.leave();
    search.leave();
  };
  const enter = () => {
    if (writing.line()) {
      void writing.keep();
      return;
    }
    if (search.line()) {
      search.next(1);
      return;
    }
    const under = begunUnder(desk);
    if (under) desk.set({ ...place, mark: under });
    if (commentAt(desk)) {
      writing.edit();
      return;
    }
    const file = fileAt(desk);
    if (!file) return;
    const item = place.mark?.item ?? null;
    const items = files.items(file.id);
    if (item !== null && items[item]?.kind === "hunk") {
      // Parts are counted by their headings. The first part of a file may have none.
      const headings = items.slice(0, item + 1).filter((each) => each.kind === "hunk").length;
      const part = headings - (items[0]?.kind === "hunk" ? 1 : 0);
      void files.expand(file.id, { part }).then((problem) => problem !== null && app.fail(problem));
      return;
    }
    files.setOpen(file.id, !files.isOpen(file.id));
    goToFile(desk, file.id);
  };

  /** T3 tells of turns and of Git, but not when another program changes a file. A turn and a commit stay what they were. */
  const canRead = () =>
    files.state().problem !== null ||
    (phase() === "connected" && source.kind !== "turn" && source.kind !== "commit");
  /** In place of the files when there are none. */
  const nothing = (): string | null => {
    const { loading, files: all } = files.state();
    if (undecided || (all.length === 0 && (loading || phase() === "connecting")))
      return clock.now() - opened < LOADING_AFTER_MS ? "" : "Loading";
    if (all.length > 0) return null;
    return wordsForNothing(desk);
  };

  /** The row of the next or the previous file, or -1. */
  const toFile = (by: 1 | -1) => seek(desk.rows(), indexAt(desk), by, (row) => row.item === null);
  const hints = (): ReadonlyArray<HintEntry> => {
    if (writing.line())
      return [
        { id: "page.enter", label: "keep" },
        { id: "page.back", label: "leave it" },
        "box.newLine",
      ];
    if (search.line())
      return [
        { id: "page.enter", label: "next" },
        { keys: "↑↓", label: "previous, next" },
        { id: "page.back", label: "back" },
        { id: "page.other", label: "read from here" },
      ];
    if (nothing() !== null)
      return ["diff.sources", ...(canRead() ? ["app.goOn"] : []), "app.menu", "page.back"];
    const file = fileAt(desk);
    const comment = commentAt(desk);
    const item = place.mark?.item;
    const isHunk = file && item != null && files.item(file.id, item)?.kind === "hunk";
    const isHalf = begunUnder(desk) !== null || (comment !== null && isBegun(comment));
    const label = isHalf
      ? "go on"
      : comment
        ? "edit"
        : isHunk
          ? "more lines"
          : file && files.isOpen(file.id)
            ? "close file"
            : "open file";
    return [
      { id: "page.step", label: "line" },
      ...(toFile(-1) >= 0 || toFile(1) >= 0 ? [{ id: "page.jump", label: "file" }] : []),
      comment ? "comment.remove" : "diff.comment",
      "page.back",
      ...(working() ? [{ id: "app.menu", label: "commit, push" }, "diff.out"] : []),
      { id: "page.enter", label },
      "diff.sources",
    ];
  };

  const status = (columns: number): Status => {
    const state = repository.state();
    if (state.running)
      return {
        left: [icon("working"), inked(` ${progress(app, state, "")}`, "working")],
        right: [],
      };
    if (writing.line())
      return {
        left: [bold(writing.words())],
        right: columns > 80 ? [quiet("goes with your next message")] : [],
      };
    if (search.line()) return { left: [bold("Find"), quiet(`  ${search.words()}`)], right: [] };
    const list = files.list();
    const file = fileAt(desk);
    const index = file ? list.indexOf(file) : -1;
    const waiting = comments().length;
    const left: Array<Span> = [];
    if (index >= 0) left.push(quiet(`File ${index + 1} of ${list.length}`));
    if (working() && included() !== null)
      left.push(quiet(`   ${count(list.filter(isOut).length, "file")} not in the commit`));
    if (waiting > 0) {
      const words = `${count(waiting, "comment")} ${waiting === 1 ? "goes" : "go"} with your next message`;
      left.push(inked(`   ${columns < 70 ? count(waiting, "comment") : words}`, "woke"));
    }
    const half = begun.get().length;
    if (half > 0) left.push(inked(`   ${half} not finished`, "woke"));
    const right = [
      files.state().loading && list.length > 0 ? "Reading again" : "",
      app.settings().diffIgnoreWhitespace ? "blanks ignored" : "",
    ].filter(Boolean);
    return { left, right: right.length > 0 ? [quiet(right.join(", "))] : [] };
  };

  /** The mark can lose its row: a file was folded, or is not changed any more. */
  const goBack = () => {
    if (wanted === null) return;
    const { file, line, above } = wanted;
    const { loading, files: all } = files.state();
    if (!all.some(({ id }) => id === file)) {
      if (!loading) wanted = null;
      return;
    }
    if (line !== null && !files.isOpen(file)) files.setOpen(file, true);
    if (line !== null && files.items(file).length === 0) return;
    const mark = { file, item: itemOf(files.items(file), line), comment: null };
    rows = files.rows(width);
    const at = findMark(rows, mark);
    if (at < 0) return;
    wanted = null;
    place = { mark, from: null, top: clampTop(at - above, rows.length, height) };
  };
  const findPlace = () => {
    goBack();
    if (findMark(rows, place.mark) < 0) {
      const { mark } = place;
      const heading = rows.findIndex((row) => row.file === mark?.file && !row.passed);
      const row = rows[heading >= 0 ? heading : rows.findIndex((each) => !each.passed)];
      place = {
        ...place,
        from: null,
        mark: row ? { file: row.file, item: row.item, comment: null } : null,
      };
    }
    place = { ...place, top: clampTop(place.top, rows.length, height) };
  };

  const body = (surface: Surface, view: PageView) => {
    ({ width, height } = surface);
    const words = nothing();
    if (words !== null) {
      for (const [row, line] of paragraph(words, width, { style: QUIET }).entries())
        surface.text(0, row + 1, line.spans, undefined, width);
      return { above: 0, below: 0 };
    }
    const query = search.look();
    rows = files.rows(width);
    findPlace();
    const { top, mark } = place;
    const lines = rangeAt(desk);
    surface.selectable({ x: 0, y: 0, width, height });
    surface.hit({ x: 0, y: 0, width, height }, (event) => {
      if (event.action !== "wheel-up" && event.action !== "wheel-down") return false;
      const by = event.action === "wheel-up" ? -WHEEL_ROWS : WHEEL_ROWS;
      desk.set(scroll(place, rows, height, by));
      return true;
    });
    const isMarked = (row: Row) =>
      mark !== null &&
      !row.passed &&
      row.file === mark.file &&
      row.comment === mark.comment &&
      (row.item === null || lines === null
        ? row.item === mark.item
        : row.item >= lines[0] && row.item <= lines[1]);
    rows.slice(top, top + height).forEach((row, y) => {
      surface.line(y, query === "" ? row.line : marked(row.line, query, row.item === null ? 3 : 2));
      if (view.active && isMarked(row)) surface.text(0, y, [icon("bar")]);
      if (row.passed) return;
      surface.hit({ x: 0, y, width, height: 1 }, (event) => {
        if (event.action !== "press" || event.button !== "left") return false;
        app.focusPage();
        leaveLine();
        desk.set({
          ...place,
          from: null,
          mark: { file: row.file, item: row.item, comment: row.comment },
        });
        if (row.item === null || files.item(row.file, row.item)?.kind === "hunk") enter();
        return true;
      });
    });
    return { above: top, below: Math.max(0, rows.length - top - height) };
  };

  return {
    key: diffKey(ref),
    get place() {
      return app.settings().diffLayout === "split" ? ("full" as const) : ("wide" as const);
    },
    thread: () => ref,
    where,
    source: () => source,
    show: desk.show,
    repository,
    draft: handle.draft,
    file: () => fileAt(desk),
    comment: () => commentAt(desk),
    goToBegun: (name) => goToBegun(desk, name, writing.edit),
    included,
    several: () => folder === undefined && !repository.state().repository && others.length > 0,
    isOut,
    committed: () => {
      out.clear();
      act.refresh();
    },
    counts: () => {
      const all = files.state().files;
      return { going: all.filter((file) => !out.has(file.path)).length, all: all.length };
    },
    writing,
    act,
    again: desk.again,
    title: () => ({
      text: `${sourceTitle(source, files.state().base, commits)}${nameOf()}`,
      // What it belongs to stands last, so that a narrow window cuts it and not the branch or the numbers.
      more: [...titleEnd(desk), ...belongsTo()],
    }),
    places: () => (typing() ? ["diff:write", "diff", "write"] : ["diff:read", "diff"]),
    marked: () => {
      if (commentAt(desk)) return ["comment", "diff"];
      if (!fileAt(desk)) return ["diff"];
      // Uncommitted changes are here to be committed, all others to be read.
      return working() ? ["diff", "file"] : ["file", "diff"];
    },
    hints,
    status,
    body,
    line: () => ({
      state: typing() ?? EMPTY_LINE,
      placeholder: writing.line()
        ? "What should change here?"
        : search.line()
          ? "Text in the changes"
          : nothing() === null
            ? "i to comment on this line"
            : "",
      focused: typing() !== null,
      change: (next) => {
        if (writing.line()) writing.change(next);
        else search.change(next);
      },
      focus: () => {
        if (!typing() && nothing() === null) writing.begin();
      },
    }),
    ticking: () => repository.state().running !== null,
    moves: {
      step: (by) => {
        if (search.line()) search.next(by);
        else if (!writing.line()) desk.set(step(place, desk.rows(), height, by));
      },
      turn: (by) => desk.set(turn(place, desk.rows(), height, by)),
      edge: (to) => {
        const ends = desk.rows();
        const wanted =
          to === "start"
            ? ends.findIndex((row) => !row.passed)
            : ends.findLastIndex((row) => !row.passed);
        desk.set(goTo(place, ends, height, wanted));
      },
      jump: (by) => {
        const next = toFile(by);
        if (next >= 0) desk.set(goTo(place, rows, height, next, "top"));
      },
      enter,
      get other() {
        return search.line() ? () => search.leave() : undefined;
      },
      copy: () => {
        const comment = commentAt(desk);
        const file = fileAt(desk);
        const lines = rangeAt(desk);
        if (comment) app.copy(comment.text, "Comment");
        else if (file && lines) {
          const texts = files
            .items(file.id)
            .slice(lines[0], lines[1] + 1)
            .filter(({ kind }) => kind !== "hunk" && kind !== "note")
            .map(({ text }) => text);
          app.copy(texts.join("\n"), texts.length === 1 ? "Line" : count(texts.length, "line"));
        } else act.copyPath();
      },
      filter: act.pickFile,
      find: () => {
        writing.leave();
        search.begin();
      },
    },
    goOn: () => (canRead() ? { words: "read again", run: act.refresh } : null),
    stop: () =>
      repository.state().running?.canCancel
        ? {
            name: "Stop the push",
            still: () => repository.state().running?.canCancel === true,
            run: () => repository.git.cancel(),
          }
        : null,
    back: () => {
      if (!typing()) return false;
      leaveLine();
      return true;
    },
    close: () => {
      const { mark } = place;
      if (mark && !undecided)
        keepPlace(app, ref, {
          source,
          lastRun: turnsOf(handle.get()).at(-1)?.runId ?? null,
          only,
          file: mark.file,
          line: mark.item === null ? null : files.item(mark.file, mark.item),
          above: findMark(rows, mark) - place.top,
        });
      for (const stop of stops) stop();
      files.close();
      repository.close();
      handle.close();
    },
  };
}
