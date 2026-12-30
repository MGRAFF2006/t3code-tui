/** Markdown for what is marked in the box, or for the word or line the cursor is in. A second time takes it away. */
import { type Document, fromText, join, slice } from "../../ui/editor/document.ts";
import { edit, type EditorState, selection } from "../../ui/editor/state.ts";
import { wordAround } from "../../ui/editor/words.ts";
import { matching } from "../matching.ts";
import type { Desk } from "./types.ts";

type Change = (line: EditorState) => EditorState;

const around =
  (mark: string): Change =>
  (line) => {
    const { document } = line;
    const marked = selection(line);
    const { start, end } =
      marked.start === marked.end ? wordAround(document.text, marked.start) : marked;
    const { text } = document;
    const size = mark.length;
    if (text.slice(start - size, start) === mark && text.slice(end, end + size) === mark)
      return edit(line, { start: start - size, end: end + size }, slice(document, start, end));
    const next = edit(
      line,
      { start, end },
      join(fromText(mark), slice(document, start, end), fromText(mark)),
    );
    if (start !== end) return next;
    // Nothing to mark yet, so the cursor goes between the signs.
    const at = start + size;
    return { ...next, caret: { at, anchor: at, rowEnd: false } };
  };

/** What a row can begin with. One takes the place of the other. */
const SIGNS = /^(?:- \[[ x]\] |[-*] |\d+\. |#{1,6} |> )/u;

/** Every line of the selection, or the one with the cursor. `sign` gets the number of the line. */
const before =
  (sign: (index: number) => string, is: RegExp, replaces = SIGNS): Change =>
  (line) => {
    const { document } = line;
    const marked = selection(line);
    const start = marked.start === 0 ? 0 : document.text.lastIndexOf("\n", marked.start - 1) + 1;
    const found = document.text.indexOf("\n", marked.end);
    const end = found < 0 ? document.text.length : found;
    const rows: Array<Document> = [];
    let from = start;
    for (const row of document.text.slice(start, end).split("\n")) {
      rows.push(slice(document, from, from + row.length));
      from += row.length + 1;
    }
    const isAll = rows.every(({ text }) => is.test(text));
    const changed = rows.map((row, index) => {
      const old = (isAll ? is : replaces).exec(row.text)?.[0].length ?? 0;
      const rest = slice(row, old, row.text.length);
      return isAll ? rest : join(fromText(sign(index)), rest);
    });
    return edit(
      line,
      { start, end },
      join(...changed.flatMap((row, index) => (index === 0 ? [row] : [fromText("\n"), row]))),
    );
  };

const block: Change = (line) => {
  const { start, end } = selection(line);
  const next = edit(
    line,
    { start, end },
    join(fromText("```\n"), slice(line.document, start, end), fromText("\n```")),
  );
  const at = end + 4;
  return start === end ? { ...next, caret: { at, anchor: at, rowEnd: false } } : next;
};

export const FORMATS: ReadonlyArray<{
  readonly name: string;
  readonly looks: string;
  readonly change: Change;
}> = [
  { name: "Bold", looks: "**bold**", change: around("**") },
  { name: "Italic", looks: "_italic_", change: around("_") },
  { name: "Struck through", looks: "~~gone~~", change: around("~~") },
  { name: "Code", looks: "`code`", change: around("`") },
  { name: "Code block", looks: "```", change: block },
  { name: "Heading", looks: "## Heading", change: before(() => "## ", /^#{1,6} /u) },
  { name: "List", looks: "- item", change: before(() => "- ", /^[-*] (?!\[)/u) },
  {
    name: "Numbered list",
    looks: "1. item",
    change: before((index) => `${index + 1}. `, /^\d+\. /u),
  },
  { name: "To-do list", looks: "- [ ] item", change: before(() => "- [ ] ", /^- \[[ x]\] /u) },
  { name: "Quote", looks: "> words", change: before(() => "> ", /^> /u, /^> /u) },
];

export function chooseFormat({ app, box, go }: Desk): void {
  app.open({
    kind: "pick",
    title: "Format the text",
    placeholder: "Type to filter: bold, code, list",
    enter: "format",
    rows: (query) =>
      matching(FORMATS, query, ({ name }) => [name]).map(({ name, looks, change }) => ({
        key: name,
        title: name,
        note: looks,
        run: () => {
          go("write");
          box.change(change(box.line()));
        },
      })),
  });
}
