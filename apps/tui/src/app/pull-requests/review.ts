/** The changes of a pull request: comments on lines that wait until the review is submitted, and files ticked as viewed. */
import type { ReviewGuide } from "../../client/areas/guide/types.ts";
import type { PullRequest, PullRequestRef } from "../../client/areas/pulls/types.ts";
import { bold, inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import type { Span, Surface } from "../../ui/types.ts";
import { type Acts, createActs } from "../diff/acts.ts";
import { type Desk, fileAt, goToFile, indexAt } from "../diff/desk.ts";
import { marked as withFound } from "../diff/find.ts";
import { goTo, type Row, scroll, seek, step, turn } from "../diff/rows.ts";
import { createSearch } from "../diff/search.ts";
import { count, running } from "../format.ts";
import type { App, HintEntry, Page, PageView } from "../types.ts";
import { asWhom } from "./as-whom.ts";
import { type BegunPart, rowsOf, scopeOf } from "./half-comments.ts";
import { readAgain } from "./reading-again.ts";
import { createReviewActs, type ReviewActs } from "./review-acts.ts";
import { createReviewDesk, type ReviewStart } from "./review-desk.ts";
import type { ReviewDrafts } from "./review-drafts.ts";
import { type Note, positionOf } from "./review-notes.ts";
import { spotActs } from "./spot-acts.ts";
import { createWriting } from "./writing.ts";

const WHEEL_ROWS = 3;
export interface ReviewPage extends Page {
  readonly pull: PullRequest;
  readonly drafts: ReviewDrafts;
  readonly begun: BegunPart;
  readonly hasFile: () => boolean;
  readonly note: () => Note | null;
  readonly isViewed: () => boolean;
  /** null for one commit. */
  readonly guide: ReviewGuide | null;
  readonly isByGuide: () => boolean;
  readonly setByGuide: (on: boolean) => void;
  /** Changes of one commit are only read. */
  readonly isCommit: boolean;
  readonly act: ReviewActs &
    Pick<Acts, "allFiles" | "hunk" | "copyPath" | "copyPatch" | "pickFile">;
}
export const isReview = (page: Page): page is ReviewPage => page.places().includes("review");

export function createReview(app: App, ref: PullRequestRef, start: ReviewStart = {}): ReviewPage {
  const review = createReviewDesk(app, ref, start);
  const { pull, drafts, commit, viewed, order, set, place, rows, height } = review;
  const files = review.files();
  // Search and file actions of the diff page only touch what a review has too.
  const desk = review as unknown as Desk;
  const writing = createWriting(app, ref.environmentId, scopeOf(ref), asWhom(app, ref).short);
  review.watchLine(() => writing.target()?.key ?? null);
  const search = createSearch(desk);
  const acts = createReviewActs(review, writing);
  const { allFiles, hunk, copyPath, copyPatch, pickFile } = createActs(desk);

  const typing = () => (writing.target() ? writing.line() : search.line());
  const leaveLine = () => {
    writing.leave();
    search.leave();
  };
  const nothing = (): string | null => {
    const { loading, problem, files: all } = files.state();
    if (all.length > 0) return null;
    return loading ? "Loading" : (problem ?? "There are no changes in it.");
  };
  const spotAt = () => {
    const spot = review.spot();
    return spot && spotActs(review, spot);
  };
  const enter = () => {
    if (writing.target()) {
      void writing.send();
      return;
    }
    if (search.line()) {
      search.next(1);
      return;
    }
    const spot = spotAt();
    if (spot) {
      spot.enter?.run();
      return;
    }
    const under = review.halfUnder();
    if (under) review.set({ ...place(), mark: under });
    const note = review.note();
    if (note?.kind === "guide") return;
    if (note?.kind === "mine") {
      acts.edit();
      return;
    }
    if (note) {
      review.setOpen(note, !review.isOpen(note));
      return;
    }
    if (review.item()?.kind === "hunk") {
      app.fail(
        "T3 only gets the changed parts of a pull request. b shows the rest in the browser.",
      );
      return;
    }
    const file = fileAt(desk);
    if (!file) return;
    files.setOpen(file.id, !files.isOpen(file.id));
    goToFile(desk, file.id);
  };
  const enterWords = (): string | null => {
    const spot = spotAt();
    if (spot) return spot.enter?.words ?? null;
    const note = review.note();
    if (note?.kind === "guide") return null;
    const isHalf = note?.kind === "mine" && note.half !== undefined;
    if (isHalf || review.halfUnder() !== null) return "go on";
    if (note) return note.kind === "mine" ? "edit" : review.isOpen(note) ? "close" : "open";
    if (review.item()?.kind === "hunk") return null;
    const file = fileAt(desk);
    return file && files.isOpen(file.id) ? "close file" : "open file";
  };

  const hints = (): ReadonlyArray<HintEntry> => {
    const target = writing.target();
    if (target)
      return [
        { id: "page.enter", label: target.enter },
        { id: "page.back", label: "leave it" },
        { keys: "^J", label: "new line" },
      ];
    if (search.line())
      return [
        { id: "page.enter", label: "next" },
        { keys: "↑↓", label: "previous, next" },
        { id: "page.back", label: "back" },
        { id: "page.other", label: "read from here" },
      ];
    if (nothing() !== null) return ["page.back"];
    const note = review.note();
    const words = enterWords();
    const isByGuide = order?.shown() != null;
    return [
      { id: "page.step", label: "line" },
      { id: "page.jump", label: isByGuide ? "stop, file" : "file" },
      // The way back has to stay in sight in a narrow window.
      ...(order?.guide.get().guide
        ? [{ id: "review.order", label: isByGuide ? "by file" : "by guide" }]
        : []),
      ...(review.spot()
        ? []
        : [
            note?.kind === "mine"
              ? "review.remove"
              : note?.kind === "thread"
                ? { id: "page.other", label: "reply" }
                : "review.comment",
          ]),
      ...(commit ? [] : ["review.view", { id: "app.menu", label: "submit" }]),
      "page.back",
      ...(words === null ? [] : [{ id: "page.enter", label: words }]),
    ];
  };

  const body = (surface: Surface, view: PageView) => {
    const { width } = surface;
    const words = nothing();
    if (words !== null) {
      const lines = paragraph(words, width, { style: QUIET });
      lines.forEach((line, y) => surface.line(y + 1, line));
      return { above: 0, below: 0 };
    }
    review.look(width, surface.height);
    // A match can open its file, so the rows are read after it.
    const query = search.look();
    const all = review.look(width, surface.height);
    const { top, mark } = place();
    surface.selectable({ x: 0, y: 0, width, height: surface.height });
    surface.hit({ x: 0, y: 0, width, height: surface.height }, (event) => {
      if (event.action !== "wheel-up" && event.action !== "wheel-down") return false;
      const by = event.action === "wheel-up" ? -WHEEL_ROWS : WHEEL_ROWS;
      set(scroll(place(), all, height(), by));
      return true;
    });
    all.slice(top, top + surface.height).forEach((row, y) => {
      const gutter = row.item === null ? 3 : 2;
      surface.line(y, query === "" ? row.line : withFound(row.line, query, gutter));
      if (row.passed) return;
      const isMarked =
        row.file === mark?.file && row.item === mark.item && row.comment === mark.comment;
      if (view.active && isMarked) surface.text(0, y, [icon("bar")]);
      surface.hit({ x: 0, y, width, height: 1 }, (event) => {
        if (event.action !== "press" || event.button !== "left") return false;
        app.focusPage();
        leaveLine();
        const { file, item, comment } = row;
        set({ ...place(), from: null, mark: { file, item, comment } });
        // A discussion is long, so the first click only marks it.
        const spot = spotAt();
        if (spot ? spot.enter !== null : item === null || (comment !== null && isMarked)) enter();
        return true;
      });
    });
    return { above: top, below: Math.max(0, all.length - top - surface.height) };
  };

  return {
    key: `review:${ref.host}/${ref.repository}#${ref.number}:${commit?.sha ?? ""}`,
    get place() {
      return app.settings().diffLayout === "split" ? ("full" as const) : ("wide" as const);
    },
    pull,
    drafts,
    begun: {
      rows: () => (commit ? [] : rowsOf(review.half)),
      go: async (key) => {
        if (!(await review.goToHalf(key))) return false;
        acts.edit();
        return true;
      },
    },
    hasFile: () => fileAt(desk) !== null,
    note: review.note,
    isCommit: commit !== null,
    guide: order?.guide ?? null,
    isByGuide: () => order?.shown() != null,
    setByGuide: review.setByGuide,
    isViewed: () => viewed.has(fileAt(desk)?.path ?? ""),
    act: { ...acts, allFiles, hunk, copyPath, copyPatch, pickFile },
    title: () => {
      const { details } = pull.get();
      const list = files.list();
      const sum = (key: "additions" | "deletions") =>
        list.reduce((total, file) => total + file[key], 0);
      return {
        text: commit
          ? `${commit.sha.slice(0, 7)} ${commit.subject}`
          : `#${ref.number}${details ? ` ${details.title}` : ""}`,
        ...(list.length > 0 && {
          more: [
            quiet(`${count(list.length, "file")} `),
            inked(`+${sum("additions")} `, "added"),
            inked(`−${sum("deletions")}`, "removed"),
          ],
        }),
      };
    },
    places: () => (typing() ? ["review:write", "review", "write"] : ["review:read", "review"]),
    marked: () => {
      const note = review.note();
      const kinds =
        note === null || note.kind === "guide"
          ? []
          : [note.kind === "mine" ? "draft-comment" : "discussion"];
      return [...kinds, "review", "pull"];
    },
    hints,
    status: (columns) => {
      const target = writing.target();
      if (target)
        return {
          left: writing.heading(),
          right: columns > 80 && target.enter === "keep" ? [quiet("waits until you submit")] : [],
        };
      if (search.line()) return { left: [bold("Find"), quiet(`  ${search.words()}`)], right: [] };
      const list = review.inOrder();
      const file = fileAt(desk);
      const guide = order?.shown() ?? null;
      const stop = guide && review.stop();
      const index = file ? list.indexOf(file) : -1;
      const waiting = commit ? 0 : drafts.get().comments.length;
      const seen = list.filter(({ path }) => viewed.has(path)).length;
      const left: Array<Span> = [];
      if (guide && stop !== null)
        left.push(quiet(`Stop ${stop} of ${guide.stops.length}${index >= 0 ? "   " : ""}`));
      if (index >= 0) left.push(quiet(`File ${index + 1} of ${list.length}`));
      if (seen > 0) left.push(quiet(`   ${seen} viewed`));
      if (waiting > 0) left.push(inked(`   ${count(waiting, "comment")} not submitted`, "woke"));
      const half = commit ? 0 : review.half.get().length;
      if (half > 0) left.push(inked(`   ${half} not finished`, "woke"));
      const again = files.state().loading && list.length > 0;
      const since = order?.guide.get().writingSince ?? null;
      const spent = since === null ? "" : running(since, app.clock.now());
      const words = again
        ? "Reading again"
        : since === null
          ? ""
          : columns > 90
            ? `An agent writes a review guide  ${spent}`
            : `Guide  ${spent}`;
      return { left, right: words === "" ? [] : [quiet(words)] };
    },
    body,
    // On a row of the guide there is nothing to write, so its place says what the row is for.
    foot: () => {
      const spot = spotAt();
      return spot === null ? [] : [quiet(spot.foot)];
    },
    line: () => {
      if (review.spot() !== null && typing() === null) return null;
      const isThread = review.note()?.kind === "thread";
      const canComment = nothing() === null && !commit;
      return {
        state: typing() ?? writing.line(),
        placeholder:
          writing.target()?.placeholder ??
          (search.line()
            ? "Text in the changes"
            : !canComment
              ? ""
              : isThread
                ? "Tab to reply"
                : "i to comment on this line"),
        focused: typing() !== null,
        change: (next) => (writing.target() ? writing.change(next) : search.change(next)),
        focus: () => {
          if (!typing() && canComment) acts.comment();
        },
      };
    },
    words: () => {
      const takes = review.note()?.kind === "thread" || positionOf(review.item()) !== null;
      if (typing() !== null || commit || !takes) return null;
      return {
        key: "tab",
        says: (quoted) => `Tab writes ${quoted}`,
        take: (text) => {
          acts.comment();
          // Without the right to comment that was said instead.
          if (writing.target()) writing.add(text);
        },
      };
    },
    moves: {
      step: (by) => {
        if (search.line()) search.next(by);
        else if (!writing.target()) set(step(place(), rows(), height(), by));
      },
      turn: (by) => set(turn(place(), rows(), height(), by)),
      edge: (to) => {
        const all = rows();
        const can = (row: Row) => !row.passed;
        const at = to === "start" ? all.findIndex(can) : all.findLastIndex(can);
        set(goTo(place(), all, height(), at));
      },
      jump: (by) => {
        const all = rows();
        const isJumpTarget = (row: Row, at: number) => {
          if (row.item !== null) return false;
          const kind = review.spotOf(row)?.kind;
          if (kind !== undefined && kind !== "stop" && kind !== "rest") return false;
          // A stop has several rows. Its first one is where it begins.
          const before = all[at - 1];
          return before?.passed === true || before?.file !== row.file;
        };
        const next = seek(all, indexAt(desk), by, isJumpTarget);
        if (next >= 0) set(goTo(place(), all, height(), next, "top"));
      },
      enter,
      other: () => {
        if (typing()) leaveLine();
        else acts.comment();
      },
      copy: () => {
        const spot = spotAt();
        if (spot) {
          if (spot.copy) app.copy(spot.copy.text, spot.copy.name);
          return;
        }
        const note = review.note();
        const item = review.item();
        if (note?.kind === "mine") app.copy(note.comment.text, "Comment");
        else if (note?.kind === "guide") app.copy(note.note.text, "Note");
        else if (note)
          app.copy(note.thread.remarks.map(({ text }) => text).join("\n\n"), "Discussion");
        else if (item && positionOf(item)) app.copy(item.text, "Line");
        else copyPath();
      },
      filter: pickFile,
      find: () => {
        writing.leave();
        search.begin();
      },
    },
    goOn: () =>
      readAgain(app, files.state().problem !== null || pull.get().problem !== null, () => {
        files.refresh();
        pull.refresh();
        order?.guide.refresh();
      }),
    back: () => {
      if (typing() === null) return false;
      leaveLine();
      return true;
    },
    close: () => {
      leaveLine();
      review.close();
    },
  };
}

export function openReview(app: App, ref: PullRequestRef, start: ReviewStart = {}): ReviewPage {
  const page = createReview(app, ref, start);
  app.push(page);
  return page;
}
