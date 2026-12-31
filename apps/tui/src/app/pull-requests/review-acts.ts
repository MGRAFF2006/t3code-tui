/** What can be done in a review: comment on a line, answer, tick a file, quote a line for an agent. */
import type { DiffFile } from "../../client/areas/diffs/types.ts";
import type { LineComment } from "../../client/areas/pulls/types.ts";
import { type Desk, fileAt, goToFile } from "../diff/desk.ts";
import { lineKey } from "./half-comments.ts";
import { replyTarget } from "./reply.ts";
import type { ReviewDesk } from "./review-desk.ts";
import { positionOf } from "./review-notes.ts";
import type { Writing } from "./writing.ts";

export interface ReviewActs {
  /** On a line, or in the discussion under the bar. */
  readonly comment: () => void;
  readonly edit: () => void;
  readonly remove: () => void;
  readonly view: () => void;
  /** The marked line with its file, for an agent. */
  readonly quote: () => string | null;
}

const lineOf = (position: LineComment["position"]) =>
  position.kind === "deleted" ? position.oldLine : position.newLine;
const SIGNS = { added: "+", deleted: "-", context: " " } as const;

export function createReviewActs(review: ReviewDesk, writing: Writing): ReviewActs {
  const { app, pull, drafts, commit, viewed, files, note: noteAt, item: itemAt } = review;
  // The helpers of the diff page only touch what a review has too.
  const desk = review as unknown as Desk;

  const write = (
    file: DiffFile,
    position: LineComment["position"],
    instead: LineComment | null,
  ) => {
    const line = lineOf(position);
    const name = file.path.split("/").at(-1)!;
    const send = async (text: string) => {
      const { comments, head } = drafts.get();
      const next: LineComment = {
        path: file.path,
        ...(file.previousPath != null && { previousPath: file.previousPath }),
        position,
        text,
      };
      drafts.set({
        comments: instead
          ? comments.map((each) => (each === instead ? next : each))
          : [...comments, next],
        head: comments.length === 0 ? (pull.get().details?.headSha ?? null) : head,
      });
      return { ok: true } as const;
    };
    writing.begin({
      key: lineKey({ path: file.path, position }, instead !== null),
      label: `${instead ? "Change the comment" : "Comment"} on line ${line} of ${name}`,
      placeholder: "What should change here?",
      enter: "keep",
      ...(instead && { text: instead.text }),
      needed: "Write the comment first, or leave with Esc.",
      send,
      said: instead ? "Changed." : "It waits until you submit the review, with m.",
    });
  };

  return {
    comment: () => {
      const note = noteAt();
      if (note?.kind === "thread") {
        writing.begin(replyTarget(pull, note.thread));
        return;
      }
      const file = fileAt(desk);
      const position = positionOf(itemAt());
      if (commit) app.fail("Comments go on the changes as a whole. Esc, then ^D shows them.");
      else if (pull.get().details?.can.commentOnLines === false)
        app.fail("Lines of this pull request cannot be commented now.");
      else if (!file || position === null) app.fail("Put the bar on a line of the file first.");
      else write(file, position, null);
    },
    edit: () => {
      const note = noteAt();
      const file = fileAt(desk);
      if (note?.kind !== "mine" || !file) return;
      const { comment, half } = note;
      if (half === undefined) write(file, comment.position, comment);
      else {
        // The comment it changes can be gone meanwhile. Then it is one of its own.
        const instead = half.isAgain
          ? drafts.get().comments.find((each) => lineKey(each, true) === half.key)
          : undefined;
        write(file, positionOf(itemAt()) ?? comment.position, instead ?? null);
      }
    },
    remove: () => {
      const note = noteAt();
      if (note?.kind !== "mine") return;
      if (note.half !== undefined) {
        const store = review.half.store(note.half.key);
        store.set("");
        app.undo.push(async () => {
          if (store.get() === "") store.set(note.comment.text);
          return { ok: true };
        });
        app.say("What you began is removed. ^Z undoes");
        return;
      }
      const { comments, head } = drafts.get();
      drafts.set({ comments: comments.filter((each) => each !== note.comment) });
      app.undo.push(async () => {
        drafts.set({ comments: [...drafts.get().comments, note.comment], head });
        return { ok: true };
      });
      app.say("Comment removed. ^Z undoes");
    },
    view: () => {
      const file = fileAt(desk);
      if (!file) return;
      const on = !viewed.has(file.path);
      const put = (value: boolean) => {
        if (value) viewed.add(file.path);
        else viewed.delete(file.path);
        files().setOpen(file.id, !value);
        review.changed();
      };
      put(on);
      // On to the next one that is still to be read.
      const list = review.inOrder();
      const index = list.indexOf(file);
      const left = [...list.slice(index + 1), ...list.slice(0, index)];
      const next = on ? left.find(({ path }) => !viewed.has(path)) : undefined;
      goToFile(desk, (next ?? file).id);
      void app
        .act(() => pull.setViewed(file.path, on))
        .then((done) => {
          if (!done) put(!on);
        });
    },
    quote: () => {
      const file = fileAt(desk);
      if (!file) return null;
      const item = itemAt();
      const position = positionOf(item);
      if (!item || position === null) return `\`${file.path}\``;
      const where = `${position.kind === "deleted" ? "removed line" : "line"} ${lineOf(position)}`;
      return `\`${file.path}\`, ${where}:\n\n\`\`\`diff\n${SIGNS[position.kind]}${item.text}\n\`\`\`\n`;
    },
  };
}
