/** Writing a comment in the line. What was begun stands under its lines until it is finished, however it was left. */
import type { DiffFile } from "../../client/areas/diffs/types.ts";
import { createLine, type LineState, lineText } from "../../ui/blocks/line.ts";
import { aboutLines, isBegun } from "./begun.ts";
import { type Comment, commentTarget, withComment, withoutComment } from "./comments.ts";
import type { TextStore } from "../half-written.ts";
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
  readonly store: TextStore;
  readonly name: string;
}

export interface Writing {
  readonly line: () => LineState | null;
  readonly change: (line: LineState) => void;
  readonly begin: () => void;
  readonly edit: () => void;
  readonly keep: () => Promise<void>;
  readonly leave: () => void;
  readonly remove: () => void;
  /** What is being written now, so that it does not stand under its lines as well. */
  readonly name: () => string | null;
  /** `Comment on line 22 of clock.ts` */
  readonly words: () => string;
}

export function createWriting(desk: Desk): Writing {
  const { app, handle } = desk;
  let subject: Subject | null = null;
  let line: LineState = createLine();

  /** Goes on with what was begun for these lines, if there is something. */
  const write = (file: DiffFile, from: number, to: number, instead: Comment | null) => {
    void formatter();
    const items = desk.files().items(file.id);
    const about = aboutLines(items, file.path, from, to, instead);
    const here = desk.files().comments(file.id).get(to) ?? [];
    const before = here.find(
      (each) => isBegun(each) && each.about.instead === about.instead && each.quote === about.quote,
    );
    const known = before && isBegun(before) ? before.about : about;
    const store = desk.begun.store(known);
    subject = { file, from, to, instead, store, name: desk.begun.nameOf(known) };
    line = createLine({ text: store.get() || (instead?.text ?? ""), multiline: true });
    app.redraw();
  };

  return {
    line: () => (subject ? line : null),
    change: (next) => {
      line = next;
      const text = lineText(line);
      subject?.store.set(text.trim() === "" || text === subject.instead?.text ? "" : text);
    },
    begin: () => {
      const file = fileAt(desk);
      const lines = rangeAt(desk);
      const kind = file && lines ? desk.files().item(file.id, lines[1])?.kind : undefined;
      if (!file || !lines || kind === undefined || kind === "note" || kind === "hunk") {
        app.fail("Put the bar on a line of the file first.");
        return;
      }
      write(file, lines[0], lines[1], null);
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
      // A change of a finished comment that is gone meanwhile becomes one of its own.
      const instead = isBegun(comment)
        ? (desk.comments().find(({ source }) => source === comment.about.instead) ?? null)
        : comment;
      write(file, from, item, instead);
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
      now.store.set("");
      subject = null;
      desk.set({ ...desk.place(), from: null });
      app.say(instead ? "Changed." : "It goes with your next message. i writes another comment.");
    },
    leave: () => {
      if (!subject) return;
      subject = null;
      app.redraw();
    },
    remove: () => {
      const comment = commentAt(desk);
      if (!comment) return;
      const { draft } = handle;
      const { mark } = desk.place();
      desk.set({ ...desk.place(), mark: mark && { ...mark, comment: null } });
      if (isBegun(comment)) {
        const store = desk.begun.store(comment.about);
        store.set("");
        app.undo.push(async () => {
          if (store.get() === "") store.set(comment.text);
          return { ok: true };
        });
        app.say("What you began is removed. ^Z undoes");
        return;
      }
      draft.set(withoutComment(draft.get(), comment));
      app.undo.push(async () => {
        draft.set(withComment(draft.get(), comment.source, null));
        return { ok: true };
      });
      app.say("Comment removed. ^Z undoes");
    },
    name: () => subject?.name ?? null,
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
