/** Comments on lines of a file. They live in the draft of the thread, in T3's own form, and go with the next message. */
import type { Draft, ThreadRef } from "../../client/types.ts";
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { type About, begunComments, isBegun } from "../diff/begun.ts";
import { type Comment, readComments, withComment, withoutComment } from "../diff/comments.ts";
import type { TextStore } from "../half-written.ts";
import type { App } from "../types.ts";
import { undoOn } from "./undo.ts";

/** T3's own formatter. It brings a good part of T3 with it, so it comes with the first comment. */
const formatter = () => import("@t3tools/shared/reviewCommentFormat");

export interface Range {
  readonly from: number;
  readonly to: number;
}
interface Subject extends Range {
  readonly instead: Comment | null;
  readonly store: TextStore;
  readonly name: string;
}

export interface FileComments {
  /** By the line they stand under. */
  readonly at: (lines: ReadonlyArray<string>) => ReadonlyMap<number, ReadonlyArray<Comment>>;
  readonly line: () => LineState | null;
  readonly change: (line: LineState) => void;
  readonly begin: (lines: ReadonlyArray<string>, range: Range) => void;
  readonly edit: (lines: ReadonlyArray<string>, comment: Comment, to: number) => void;
  readonly keep: (lines: ReadonlyArray<string>) => Promise<boolean>;
  readonly leave: () => void;
  readonly remove: (comment: Comment) => void;
  /** `Comment on line 22` */
  readonly words: () => string;
}

/** The first line of what was quoted, at its old place or wherever it went. */
function placeOf(
  lines: ReadonlyArray<string>,
  { start, quote }: Pick<Comment, "start" | "quote">,
): number | null {
  const quoted = quote.split("\n");
  const fits = (at: number) => quoted.every((text, offset) => lines[at + offset] === text);
  if (fits(start)) return start;
  const first = quoted[0]!;
  for (let at = lines.indexOf(first); at >= 0; at = lines.indexOf(first, at + 1))
    if (fits(at)) return at;
  return null;
}

export function createComments(app: App, ref: ThreadRef, draft: Draft, path: string): FileComments {
  const begun = begunComments(app, ref, "file");
  let subject: Subject | null = null;
  let line: LineState = createLine();
  let known: {
    readonly text: string;
    readonly begun: unknown;
    readonly lines: ReadonlyArray<string>;
    readonly places: ReadonlyMap<number, ReadonlyArray<Comment>>;
  } | null = null;

  /** Goes on with what was begun for these lines, if there is something. */
  const write = (lines: ReadonlyArray<string>, { from, to }: Range, instead: Comment | null) => {
    void formatter();
    const about: About = {
      path,
      start: from,
      end: to,
      range: from === to ? `line ${to + 1}` : `lines ${from + 1} to ${to + 1}`,
      quote: lines.slice(from, to + 1).join("\n"),
      instead: instead?.source ?? null,
    };
    const before = begun
      .get()
      .find(
        (each) =>
          each.path === path &&
          each.quote === about.quote &&
          each.about.instead === about.instead &&
          placeOf(lines, each) === from,
      );
    const known = before?.about ?? about;
    subject = { from, to, instead, store: begun.store(known), name: begun.nameOf(known) };
    line = createLine({ text: subject.store.get() || (instead?.text ?? ""), multiline: true });
    app.redraw();
  };
  return {
    at: (lines) => {
      const text = draft.get();
      const half = begun.get(subject?.name);
      if (known?.text === text && known.begun === half && known.lines === lines)
        return known.places;
      const places = new Map<number, ReadonlyArray<Comment>>();
      const put = (comment: Comment) => {
        const start = placeOf(lines, comment);
        if (start === null) return;
        const end = start + comment.quote.split("\n").length - 1;
        places.set(end, [...(places.get(end) ?? []), comment]);
      };
      for (const comment of readComments(text)) {
        // Comments on the diff of the same file quote it in another form.
        if (comment.path !== path || !comment.source.includes(' sectionId="file:')) continue;
        put(comment);
      }
      for (const comment of half) if (comment.path === path) put(comment);
      known = { text, begun: half, lines, places };
      return places;
    },
    line: () => (subject ? line : null),
    change: (next) => {
      line = next;
      const text = lineText(line);
      subject?.store.set(text.trim() === "" || text === subject.instead?.text ? "" : text);
    },
    begin: (lines, range) => write(lines, range, null),
    edit: (lines, comment, to) =>
      write(
        lines,
        { from: to - comment.quote.split("\n").length + 1, to },
        // A change of a finished comment that is gone meanwhile becomes one of its own.
        isBegun(comment)
          ? (readComments(draft.get()).find(({ source }) => source === comment.about.instead) ??
              null)
          : comment,
      ),
    keep: async (lines) => {
      const now = subject;
      const text = lineText(line).trim();
      if (!now) return false;
      if (text === "") {
        app.fail("Write the comment first, or leave with Esc.");
        return false;
      }
      const { FILE_COMMENT_SECTION_TITLE, formatReviewCommentContext } = await formatter();
      if (subject !== now) return false;
      const source = formatReviewCommentContext(
        {
          sectionId: `file:${path}`,
          sectionTitle: FILE_COMMENT_SECTION_TITLE,
          filePath: path,
          lines: lines.map((content, index) => ({
            change: "context" as const,
            oldLineNumber: index + 1,
            newLineNumber: index + 1,
            oldPosition: index + 1,
            newPosition: index + 1,
            content,
          })),
          startIndex: now.from,
          endIndex: now.to,
        },
        text,
      );
      draft.set(withComment(draft.get(), source, now.instead));
      now.store.set("");
      subject = null;
      app.say(
        now.instead ? "Changed." : "It goes with your next message. i writes another comment.",
      );
      return true;
    },
    leave: () => {
      if (!subject) return;
      subject = null;
      app.redraw();
    },
    remove: (comment) => {
      if (isBegun(comment)) {
        const store = begun.store(comment.about);
        store.set("");
        undoOn(app, "Removal of what you began", async () => {
          if (store.get() === "") store.set(comment.text);
          return { ok: true };
        });
        app.say("What you began is removed. ^Z undoes");
        return;
      }
      draft.set(withoutComment(draft.get(), comment));
      undoOn(app, "Removal of the comment", async () => {
        draft.set(withComment(draft.get(), comment.source, null));
        return { ok: true };
      });
      app.say("Comment removed. ^Z undoes");
    },
    words: () => {
      if (!subject) return "";
      const { from, to, instead } = subject;
      const where = from === to ? `line ${to + 1}` : `lines ${from + 1} to ${to + 1}`;
      return `${instead ? "Change the comment" : "Comment"} on ${where}`;
    },
  };
}
