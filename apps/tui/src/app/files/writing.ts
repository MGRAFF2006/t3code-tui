/** Comments on lines of a file. They live in the draft of the thread, in T3's own form, and go with the next message. */
import type { Draft } from "../../client/types.ts";
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { type Comment, readComments, withComment, withoutComment } from "../diff/comments.ts";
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
}

export interface FileComments {
  /** By the line they stand under. */
  readonly at: (lines: ReadonlyArray<string>) => ReadonlyMap<number, ReadonlyArray<Comment>>;
  readonly line: () => LineState | null;
  readonly change: (line: LineState) => void;
  readonly begin: (range: Range) => void;
  readonly edit: (comment: Comment, to: number) => void;
  readonly keep: (lines: ReadonlyArray<string>) => Promise<boolean>;
  readonly leave: () => void;
  readonly remove: (comment: Comment) => void;
  /** `Comment on line 22` */
  readonly words: () => string;
}

/** The first line of what was quoted, at its old place or wherever it went. */
function placeOf(lines: ReadonlyArray<string>, { start, quote }: Comment): number | null {
  const quoted = quote.split("\n");
  const fits = (at: number) => quoted.every((text, offset) => lines[at + offset] === text);
  if (fits(start)) return start;
  const first = quoted[0]!;
  for (let at = lines.indexOf(first); at >= 0; at = lines.indexOf(first, at + 1))
    if (fits(at)) return at;
  return null;
}

export function createComments(app: App, draft: Draft, path: string): FileComments {
  const begun = new Map<string, string>();
  let subject: Subject | null = null;
  let line: LineState = createLine();
  let known: {
    readonly text: string;
    readonly lines: ReadonlyArray<string>;
    readonly places: ReadonlyMap<number, ReadonlyArray<Comment>>;
  } | null = null;

  const keyOf = ({ to, instead }: Subject) => instead?.source ?? String(to);
  const write = (next: Subject) => {
    void formatter();
    subject = next;
    line = createLine({
      text: begun.get(keyOf(next)) ?? next.instead?.text ?? "",
      multiline: true,
    });
    app.redraw();
  };
  return {
    at: (lines) => {
      const text = draft.get();
      if (known?.text === text && known.lines === lines) return known.places;
      const places = new Map<number, ReadonlyArray<Comment>>();
      for (const comment of readComments(text)) {
        // Comments on the diff of the same file quote it in another form.
        if (comment.path !== path || !comment.source.includes(' sectionId="file:')) continue;
        const start = placeOf(lines, comment);
        if (start === null) continue;
        const end = start + comment.quote.split("\n").length - 1;
        places.set(end, [...(places.get(end) ?? []), comment]);
      }
      known = { text, lines, places };
      return places;
    },
    line: () => (subject ? line : null),
    change: (next) => {
      line = next;
    },
    begin: (range) => write({ ...range, instead: null }),
    edit: (comment, to) =>
      write({ from: to - comment.quote.split("\n").length + 1, to, instead: comment }),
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
      begun.delete(keyOf(now));
      subject = null;
      app.say(
        now.instead ? "Changed." : "It goes with your next message. i writes another comment.",
      );
      return true;
    },
    leave: () => {
      if (!subject) return;
      const text = lineText(line);
      if (text.trim() !== "" && text !== subject.instead?.text) begun.set(keyOf(subject), text);
      else begun.delete(keyOf(subject));
      subject = null;
      app.redraw();
    },
    remove: (comment) => {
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
