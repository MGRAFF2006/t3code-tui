/** Writing a comment in the line. What was begun and left is still there when the same line is commented again. */
import type { DiffFile } from "../../client/areas/diffs/types.ts";
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { type Comment, commentTarget, withComment, withoutComment } from "./comments.ts";
import { commentAt, type Desk, fileAt, rangeAt } from "./desk.ts";
import { sourceTitle } from "./sources.ts";

/** T3's own formatter. It brings a good part of T3 with it, so it comes with the first comment. */
const formatter = () => import("@t3tools/shared/reviewCommentFormat");

interface Subject {
  readonly file: DiffFile;
  readonly from: number;
  readonly to: number;
  /** The comment it changes. */
  readonly instead: Comment | null;
}

export interface Writing {
  readonly line: () => LineState | null;
  readonly change: (line: LineState) => void;
  readonly begin: () => void;
  readonly edit: () => void;
  readonly keep: () => Promise<void>;
  readonly leave: () => void;
  readonly remove: () => void;
  /** `Comment on line 22 of clock.ts` */
  readonly words: () => string;
}

export function createWriting(desk: Desk): Writing {
  const { app, handle } = desk;
  const begun = new Map<string, string>();
  let subject: Subject | null = null;
  let line: LineState = createLine();

  const keyOf = ({ file, to, instead }: Subject) => `${file.path}:${instead?.source ?? to}`;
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
    line: () => (subject ? line : null),
    change: (next) => {
      line = next;
    },
    begin: () => {
      const file = fileAt(desk);
      const lines = rangeAt(desk);
      const kind = file && lines ? desk.files().item(file.id, lines[1])?.kind : undefined;
      if (!file || !lines || kind === undefined || kind === "note" || kind === "hunk") {
        app.fail("Put the bar on a line of the file first.");
        return;
      }
      write({ file, from: lines[0], to: lines[1], instead: null });
    },
    edit: () => {
      const file = fileAt(desk);
      const comment = commentAt(desk);
      const item = desk.place().mark?.item;
      if (!file || !comment || item == null) return;
      // Headings between the lines are not counted in the comment, so its beginning is looked up.
      const items = desk.files().items(file.id);
      let from = item;
      for (let left = comment.end - comment.start; left > 0 && from > 0;) {
        from -= 1;
        if (items[from]!.kind !== "hunk" && items[from]!.kind !== "note") left -= 1;
      }
      write({ file, from, to: item, instead: comment });
    },
    keep: async () => {
      const now = subject;
      const text = lineText(line).trim();
      if (!now) return;
      if (text === "") {
        app.fail("Write the comment first, or leave with Esc.");
        return;
      }
      const { formatReviewCommentContext } = await formatter();
      if (subject !== now) return;
      const { file, from, to, instead } = now;
      const source = desk.source();
      const target = commentTarget({
        items: desk.files().items(file.id),
        path: file.path,
        from,
        to,
        section: {
          id: source.kind === "turn" ? `turn:${source.runId}` : source.kind,
          title: sourceTitle(source, desk.files().state().base, desk.commits()),
        },
      });
      const { draft } = handle;
      draft.set(withComment(draft.get(), formatReviewCommentContext(target, text), instead));
      begun.delete(keyOf(now));
      subject = null;
      desk.set({ ...desk.place(), from: null });
      app.say(instead ? "Changed." : "It goes with your next message. i writes another comment.");
    },
    leave: () => {
      if (!subject) return;
      const text = lineText(line);
      if (text.trim() !== "" && text !== subject.instead?.text) begun.set(keyOf(subject), text);
      else begun.delete(keyOf(subject));
      subject = null;
      app.redraw();
    },
    remove: () => {
      const comment = commentAt(desk);
      if (!comment) return;
      const { draft } = handle;
      draft.set(withoutComment(draft.get(), comment));
      const { mark } = desk.place();
      desk.set({ ...desk.place(), mark: mark && { ...mark, comment: null } });
      app.undo.push(async () => {
        draft.set(withComment(draft.get(), comment.source, null));
        return { ok: true };
      });
      app.say("Comment removed. ^Z undoes");
    },
    words: () => {
      if (!subject) return "";
      const { file, from, to, instead } = subject;
      const number = (index: number) => {
        const item = desk.files().item(file.id, index);
        return item?.after ?? item?.before ?? "";
      };
      const lines = from === to ? `line ${number(to)}` : `lines ${number(from)} to ${number(to)}`;
      const name = file.path.split("/").at(-1)!;
      return `${instead ? "Change the comment" : "Comment"} on ${lines} of ${name}`;
    },
  };
}
