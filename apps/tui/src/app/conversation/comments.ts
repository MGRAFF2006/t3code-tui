/** Comments on lines of a diff inside a message. In the box each is one piece, in the conversation a quote. */
import type { Document, Piece } from "../../ui/editor/document.ts";
import { join, ofPiece } from "../../ui/editor/document.ts";
import { type Comment, readComments } from "../diff/comments.ts";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const lineOf = ({ range }: Comment) => range.replace(/^[^\d]*/u, "");

const pieceOf = (comment: Comment, index: number): Piece => ({
  id: `comment:${index}:${comment.path}:${comment.range}`,
  kind: "comment",
  label: `[Comment on ${nameOf(comment.path)}${lineOf(comment) ? `, line ${lineOf(comment)}` : ""}]`,
  text: comment.source,
  data: { path: comment.path },
});

/** Splits the text at its comments and turns what is between them into pieces by `rest`. */
export function withComments(text: string, rest: (text: string) => Document): Document {
  const comments = readComments(text);
  if (comments.length === 0) return rest(text);
  let at = 0;
  const parts: Array<Document> = [];
  comments.forEach((comment, index) => {
    const start = text.indexOf(comment.source, at);
    if (start < 0) return;
    parts.push(rest(text.slice(at, start)), ofPiece(pieceOf(comment, index)));
    at = start + comment.source.length;
  });
  return join(...parts, rest(text.slice(at)));
}

/** The same message as Markdown somebody can read. */
export const readableComments = (text: string): string =>
  readComments(text).reduce(
    (whole, comment) =>
      whole.replace(comment.source, () =>
        [
          `\`${comment.path}\`${lineOf(comment) ? `, line ${lineOf(comment)}` : ""}`,
          `\n${comment.text}\n`,
        ].join("\n"),
      ),
    text,
  );
