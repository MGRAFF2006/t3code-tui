/** Reading one file: its lines, comments on them, the way to the editor and back. */
import type { WorkspaceFile } from "../../client/areas/files/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import { createLine } from "../../ui/blocks/line.ts";
import { QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { formula } from "../../ui/text/formula.ts";
import type { Surface } from "../../ui/types.ts";
import { browse } from "../browse.ts";
import { firstBegun, isBegun } from "../diff/begun.ts";
import type { Comment } from "../diff/comments.ts";
import { marked as withMarks } from "../diff/find.ts";
import { count } from "../format.ts";
import { openRepository } from "../git/repository.ts";
import type { App, Page, PageView } from "../types.ts";
import { type Content, contentOf, type Loaded, loadFile } from "./content.ts";
import { askToDrop, cannotEdit, createEditing } from "./edit.ts";
import { createFind } from "./find.ts";
import { wasClosed, wasRead } from "./known.ts";
import {
  clamp,
  type Heights,
  jumpTo,
  reveal,
  scrollBy,
  START,
  type Top,
  visible,
} from "./scroll.ts";
import { hintsOf, type Situation, statusOf } from "./status.ts";
import { drawStill, drawWords } from "./still.ts";
import { follow } from "./text.ts";
import { openArchive } from "./archive.ts";
import { isArchive } from "./kinds.ts";
import { createComments } from "./writing.ts";

const WHEEL_ROWS = 3;
const LOADING_AFTER_MS = 300;
const NEWS_MS = 5_000;
const LOOK_AGAIN_MS = 5_000;
const SMALL_BYTES = 50_000;
const EMPTY_LINE = createLine();

export interface Target {
  readonly path: string;
  /** From 1. */
  readonly line: number | null;
  /** Opened from a search, which goes on here. */
  readonly find?: string;
  /** A text named it, perhaps without its folder. */
  readonly named?: boolean;
  /** It is not in the workspace but here, such as a file of an archive. */
  readonly bytes?: Uint8Array<ArrayBuffer>;
}

interface Mark {
  readonly line: number;
  readonly comment: number | null;
  /** The other end when several lines are marked. */
  readonly from: number | null;
}

export interface FilePage extends Page {
  readonly thread: () => ThreadRef;
  readonly path: () => string;
  readonly file: () => WorkspaceFile | null;
  /** Of a file that is not in the workspace. */
  readonly bytes: () => Uint8Array | null;
  readonly comment: () => Comment | null;
  readonly isText: () => boolean;
  /** Laid out instead of as it is written, or null when there is only one way. */
  readonly formatted: () => boolean | null;
  readonly toggleFormatted: () => void;
  readonly beginComment: () => void;
  readonly removeComment: () => void;
  readonly extend: (by: 1 | -1) => void;
  readonly edit: () => void;
  /** Text of the person waits that is not in the file. */
  readonly hasUnsaved: () => boolean;
  readonly dropText: () => void;
  readonly inBrowser: () => void;
  readonly again: () => void;
  /** The marked lines, from 1. */
  readonly range: () => readonly [from: number, to: number] | null;
}

export function createFilePage(app: App, ref: ThreadRef, target: Target): FilePage {
  const { client, clock } = app;
  const handle = client.open(ref);
  const repository = openRepository(app, ref);
  const opened = clock.now();
  let { path } = target;
  let loaded: Loaded | null = null;
  let content: Content | null = null;
  let problem: string | null = null;
  let reading = false;
  let readAgain = false;
  let closed = false;
  let wantsFormatted = target.line === null && target.find === undefined;
  let news: number | null = null;
  /** The next change is one that was made here. */
  let mine = false;
  let stopLooking = () => {};
  let mark: Mark = { line: Math.max(0, (target.line ?? 1) - 1), comment: null, from: null };
  let top: Top = START;
  let width = 80;
  let height = 1;
  /** Where the file was opened at is shown once its lines are there. */
  let toShow = target.line !== null;

  let comments = createComments(app, ref, handle.draft, path);
  const lines = () => content?.lines(width) ?? [];
  const isText = () => content?.kind === "text";
  const commentsAt = (line: number): ReadonlyArray<Comment> =>
    isText() ? (comments.at(lines()).get(line) ?? []) : [];
  const items = (): Heights => ({
    count: lines().length,
    height: (index) => content!.rows(index, width, commentsAt(index)).length,
  });
  const set = (next: Partial<Mark>) => {
    mark = { ...mark, ...next };
    top = reveal(items(), top, mark.line, height);
    app.redraw();
  };
  const goTo = (line: number) => {
    const last = Math.max(0, lines().length - 1);
    set({ line: Math.max(0, Math.min(line, last)), comment: null, from: null });
  };
  const find = createFind((row) => {
    mark = { line: row, comment: null, from: null };
    toShow = true;
  });

  const take = (next: Loaded) => {
    const before = loaded;
    if (before?.file.text !== undefined && before.file.text === next.file.text && !next.png) {
      loaded = next;
      mine = false;
      return;
    }
    const oldLines = isText() ? lines() : null;
    if (path !== next.file.path) {
      path = next.file.path;
      comments = createComments(app, ref, handle.draft, path);
    }
    loaded = next;
    show();
    if (!target.bytes) wasRead(ref, path);
    if (before === null) return;
    news = mine ? null : clock.now();
    mine = false;
    clock.later(NEWS_MS, () => app.redraw("data"));
    if (oldLines === null || !isText()) return;
    // What somebody reads stays where it is on the screen.
    const to = follow(oldLines, lines());
    top = { index: to(top.index), skip: top.skip };
    mark = { ...mark, line: to(mark.line), from: mark.from === null ? null : to(mark.from) };
  };
  const show = () => {
    if (loaded === null) return;
    const inUnicode = app.settings().formulas === "unicode" && app.capabilities().unicode;
    const now = contentOf(
      loaded,
      wantsFormatted,
      () => app.redraw("data"),
      inUnicode ? formula : undefined,
    );
    if (now.kind !== content?.kind) top = START;
    content = now;
  };
  const read = async () => {
    if (reading) {
      readAgain = true;
      return;
    }
    reading = true;
    const found = await loadFile(
      app,
      ref,
      loaded === null || target.bytes ? target : { path, line: null },
    );
    reading = false;
    if (closed) return;
    problem = found.ok ? null : found.message;
    if (found.ok) take(found.loaded);
    if (readAgain) {
      readAgain = false;
      void read();
    }
    app.redraw("data");
  };
  void read().then(() => {
    if (target.find !== undefined) find.begin(target.find, mark.line);
    app.redraw("data");
  });
  const editing = createEditing(app, ref, () => {
    mine = true;
    void read();
  });

  /** Somebody else may change it too, in a shell or an editor. Nobody tells us, so it is read again now and then. */
  const lookAgain = () => {
    stopLooking();
    const small = (loaded?.file.bytes ?? 0) < SMALL_BYTES;
    stopLooking = clock.later(small ? LOOK_AGAIN_MS : 6 * LOOK_AGAIN_MS, () => {
      if (loaded?.file.text != null) void read();
      lookAgain();
    });
  };

  // The agent may have changed the file whenever it did something.
  let seen = handle.get().entries;
  let wasRunning = handle.get().running;
  const watchThread = () => {
    const { entries, running } = handle.get();
    const did =
      entries !== seen &&
      entries.some(
        (entry, index) =>
          entry !== seen[index] &&
          entry.kind === "tool" &&
          entry.state !== "running" &&
          entry.action !== "read",
      );
    if (did || (wasRunning && !running)) void read();
    seen = entries;
    wasRunning = running;
    app.redraw("data");
  };
  let known = "";
  const watchGit = () => {
    const now = repository.state().files.find((file) => file.path === path);
    const next = now ? `${now.additions}:${now.deletions}` : "";
    if (next !== known && loaded !== null) void read();
    known = next;
    app.redraw("data");
  };
  watchGit();
  const isThere = () =>
    app.overview().hosts.find(({ environmentId }) => environmentId === ref.environmentId)?.phase ===
    "connected";
  let wasThere = isThere();
  const watchMachine = () => {
    const now = isThere();
    if (now && !wasThere && problem !== null) void read();
    wasThere = now;
  };
  const stops = [
    handle.subscribe(watchThread),
    handle.draft.subscribe(() => app.redraw("data")),
    repository.subscribe(watchGit),
    client.overview.subscribe(watchMachine),
    clock.later(LOADING_AFTER_MS, () => app.redraw("data")),
  ];

  const range = (): readonly [number, number] => {
    const other = mark.from ?? mark.line;
    return [Math.min(mark.line, other), Math.max(mark.line, other)];
  };
  const comment = () =>
    mark.comment === null ? null : (commentsAt(mark.line)[mark.comment] ?? null);
  const typing = () => comments.line() ?? find.line();
  const leaveLine = () => {
    comments.leave();
    find.leave();
  };
  const name = () => path.slice(path.lastIndexOf("/") + 1);

  const beginComment = () => {
    if (!isText()) {
      if (content?.kind !== "formatted") return;
      wantsFormatted = false;
      show();
      app.say("Comments belong to lines, so this is the text as it is written.");
      return;
    }
    find.leave();
    const [from, to] = range();
    comments.begin(lines(), { from, to });
  };
  /** The unfinished comment under the marked line, for an Enter that goes on with it. */
  const halfHere = () =>
    mark.comment === null && mark.from === null ? firstBegun(commentsAt(mark.line)) : -1;
  const enter = () => {
    const half = halfHere();
    if (!typing() && half >= 0) set({ comment: half, from: null });
    const at = comment();
    if (comments.line()) void comments.keep(lines()).then((kept) => kept && set({ from: null }));
    else if (find.line()) find.next(1);
    else if (at) comments.edit(lines(), at, mark.line);
    else if (isText()) beginComment();
    else if (content?.kind === "other" && isArchive(path) && !target.bytes)
      void openArchive(app, ref, path);
    else if (content?.kind === "picture" || content?.kind === "other") inBrowser();
  };
  const inBrowser = () => {
    if (target.bytes) {
      app.fail("This file is only in the archive. m has “Save a copy”.");
      return;
    }
    void client.fileAddress(ref, path, "look").then((address) => {
      if (address.ok) browse(app, address.url);
      else app.fail(`${address.message} m has “Save a copy”.`);
    });
  };
  const step = (by: 1 | -1) => {
    if (find.line()) {
      find.next(by);
      return;
    }
    if (comments.line()) return;
    if (!isText()) {
      top = scrollBy(items(), top, by, height);
      app.redraw();
      return;
    }
    // A line that goes on beyond the edge scrolls first.
    const list = items();
    const shown = visible(list, top, height).find(({ index }) => index === mark.line);
    if (shown && (by > 0 ? shown.y + list.height(mark.line) > height : shown.y < 0)) {
      top = scrollBy(list, top, by, height);
      app.redraw();
      return;
    }
    // Comments stand under their line and are passed one by one.
    const here = commentsAt(mark.line).length;
    const next = (mark.comment ?? -1) + by;
    if (by > 0 && next < here) set({ comment: next, from: null });
    else if (by < 0 && mark.comment !== null) set({ comment: next < 0 ? null : next, from: null });
    else {
      const line = mark.line + by;
      if (line < 0 || line >= lines().length) return;
      const above = commentsAt(line).length;
      set({ line, comment: by < 0 && above > 0 ? above - 1 : null, from: null });
    }
  };

  const situation = (): Situation => {
    const all = isText() ? [...comments.at(lines()).values()].flat() : [];
    const begun = all.filter(isBegun).length;
    return {
      content: content?.kind ?? null,
      writing: comments.line() ? comments.words() : null,
      finding: find.line() ? find.words() : null,
      onComment: comment() !== null,
      isDocument: loaded?.document != null,
      unsaved: editing.waiting(path),
      range: isText() ? range() : null,
      lines: isText() ? lines().length : 0,
      comments: all.length - begun,
      begun,
      truncated: loaded?.file.truncated === true,
      note:
        problem !== null && loaded !== null
          ? "old"
          : news !== null && clock.now() - news < NEWS_MS
            ? "new"
            : loaded?.file.readOnly && loaded.file.text !== null && !loaded.file.truncated
              ? "read only"
              : known === ""
                ? null
                : "not committed",
    };
  };

  const body = (surface: Surface, view: PageView) => {
    ({ width, height } = surface);
    if (loaded === null || content === null) {
      if (problem !== null) drawWords(surface, [problem, "^P finds other files."]);
      else if (clock.now() - opened >= LOADING_AFTER_MS) surface.text(3, 1, "Loading", QUIET);
      return { above: 0, below: 0 };
    }
    if (content.kind === "picture" || content.kind === "other") {
      drawStill(surface, loaded, app.capabilities());
      return { above: 0, below: 0 };
    }
    const all = lines();
    if (loaded.file.text === "") drawWords(surface, ["This file is empty."]);
    const query = find.look(all);
    if (mark.line >= all.length) mark = { ...mark, line: Math.max(0, all.length - 1), from: null };
    if (comment() === null) mark = { ...mark, comment: null };
    const list = items();
    if (toShow) top = jumpTo(list, top, mark.line, height);
    toShow = false;
    top = clamp(list, top, height);

    surface.selectable({ x: 0, y: 0, width, height });
    surface.hit({ x: 0, y: 0, width, height }, (event) => {
      if (event.action !== "wheel-up" && event.action !== "wheel-down") return false;
      top = scrollBy(items(), top, event.action === "wheel-up" ? -WHEEL_ROWS : WHEEL_ROWS, height);
      app.redraw();
      return true;
    });
    const [from, to] = range();
    const seenItems = visible(list, top, height);
    for (const { index, y } of seenItems)
      content.rows(index, width, commentsAt(index)).forEach((row, offset) => {
        const at = y + offset;
        if (at < 0 || at >= height) return;
        surface.line(
          at,
          query === "" || row.comment !== null
            ? row.line
            : withMarks(row.line, query, content!.gutters),
        );
        if (!isText()) return;
        const isMarked =
          mark.comment === null
            ? row.comment === null && index >= from && index <= to
            : index === mark.line && row.comment === mark.comment;
        if (view.active && isMarked) surface.text(0, at, [icon("bar")]);
        surface.hit({ x: 0, y: at, width, height: 1 }, (event) => {
          if (event.action !== "press" || event.button !== "left") return false;
          app.focusPage();
          const again = mark.line === index && mark.comment === row.comment;
          leaveLine();
          set({
            line: index,
            comment: row.comment,
            from: event.shift ? (mark.from ?? mark.line) : null,
          });
          if (row.comment !== null && again) enter();
          return true;
        });
      });
    const last = seenItems.at(-1);
    const cut = last !== undefined && last.y + list.height(last.index) > height;
    return {
      above: top.index + (top.skip > 0 ? 1 : 0),
      below: last === undefined ? 0 : all.length - last.index - (cut ? 0 : 1),
    };
  };

  return {
    key: `file:${ref.environmentId}:${ref.threadId}:${target.path}`,
    place: "wide",
    thread: () => ref,
    path: () => path,
    file: () => loaded?.file ?? null,
    bytes: () => target.bytes ?? null,
    comment,
    isText,
    formatted: () => (loaded?.canFormat ? content?.kind === "formatted" : null),
    toggleFormatted: () => {
      wantsFormatted = content?.kind !== "formatted";
      leaveLine();
      show();
      app.redraw();
    },
    beginComment,
    removeComment: () => {
      const at = comment();
      if (at) comments.remove(at);
    },
    extend: (by) => {
      const line = mark.line + by;
      if (!isText() || line < 0 || line >= lines().length) return;
      set({ line, comment: null, from: mark.from ?? mark.line });
    },
    hasUnsaved: () => editing.waiting(path),
    dropText: () => askToDrop(app, name(), () => editing.discard(path)),
    edit: () => {
      const file = loaded?.file;
      if (!file) return;
      const reason = cannotEdit(file);
      if (reason !== null) app.fail(reason);
      else void editing.edit(file, isText() ? mark.line + 1 : 1);
    },
    inBrowser,
    again: () => void read(),
    range: () => {
      const [from, to] = range();
      return isText() ? [from + 1, to + 1] : null;
    },
    title: () => {
      const folder = path.slice(0, Math.max(0, path.lastIndexOf("/")));
      return {
        text: name(),
        where: [app.rowOf(ref)?.projectTitle, folder].filter(Boolean).join(", "),
      };
    },
    places: () => (typing() ? ["file:write", "file", "write"] : ["file:read", "file"]),
    marked: () => (comment() ? ["fileComment", "file:any"] : ["file:any"]),
    hints: () => hintsOf(situation()),
    status: (columns) => statusOf(situation(), columns),
    body,
    line: () => ({
      state: typing() ?? EMPTY_LINE,
      placeholder: comments.line()
        ? "What about this?"
        : find.line()
          ? "Text in this file"
          : isText()
            ? "i to comment on this line"
            : "",
      focused: typing() !== null,
      change: (next) => (comments.line() ? comments.change(next) : find.change(next)),
      focus: () => {
        if (!typing() && isText()) beginComment();
      },
    }),
    moves: {
      step,
      turn: (by) => {
        if (content === null) return;
        top = scrollBy(items(), top, by * Math.max(1, height - 2), height);
        if (isText()) {
          const now = visible(items(), top, height).map(({ index }) => index);
          const edge = by > 0 ? now.at(-1)! : now[0]!;
          // The bar goes along, so that no letter acts on a line nobody sees.
          if (!now.includes(mark.line) || edge === lines().length - 1 || edge === 0)
            mark = { line: edge, comment: null, from: null };
        }
        app.redraw();
      },
      edge: (to) => {
        if (isText()) goTo(to === "start" ? 0 : lines().length - 1);
        top = to === "start" ? START : clamp(items(), { index: Infinity, skip: 0 }, height);
      },
      jump: (by) => {
        const places = isText() ? [...comments.at(lines()).keys()].toSorted((a, b) => a - b) : [];
        const next =
          by > 0
            ? places.find((line) => line > mark.line)
            : places.findLast((line) => line < mark.line);
        if (next !== undefined) set({ line: next, comment: 0, from: null });
        else
          app.say(
            places.length === 0
              ? "Your comments would be next. ^F finds text."
              : "No other comment that way.",
          );
      },
      enter,
      get other() {
        return find.line() ? () => find.leave() : undefined;
      },
      copy: () => {
        const at = comment();
        const text = loaded?.file.text;
        if (at) app.copy(at.text, "Comment");
        else if (isText()) {
          const [from, to] = range();
          app.copy(
            lines()
              .slice(from, to + 1)
              .join("\n"),
            from === to ? "Line" : count(to - from + 1, "line"),
          );
        } else if (content?.kind === "formatted" && text) app.copy(text, "File");
        else app.copy(path, "Path");
      },
      find: () => {
        comments.leave();
        if (content?.kind === "text" || content?.kind === "formatted")
          find.begin("", isText() ? mark.line : top.index);
      },
    },
    goOn: () => {
      const file = loaded?.file;
      if (file && editing.waiting(path))
        return { words: "save your edit", run: () => void editing.saveAgain(file) };
      return problem === null ? null : { words: "read again", run: () => void read() };
    },
    back: () => {
      if (!typing()) return false;
      leaveLine();
      return true;
    },
    shown: () => {
      // The way formulas are shown can have changed meanwhile.
      if (loaded?.canFormat === true) show();
      if (loaded !== null) void read();
      lookAgain();
    },
    hidden: () => stopLooking(),
    close: () => {
      closed = true;
      if (!target.bytes && loaded !== null)
        wasClosed({ ref, path, line: isText() ? mark.line + 1 : null });
      stopLooking();
      for (const stop of stops) stop();
      repository.close();
      handle.close();
    },
  };
}
