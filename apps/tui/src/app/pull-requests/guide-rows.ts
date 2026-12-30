/** The changes in the order of a review guide: each stop with its words and its files, then what no stop names. Pure. */
import type { DiffFile } from "../../client/areas/diffs/types.ts";
import type { Guide, GuideExcerpt, GuideNote, GuideStop } from "../../client/areas/guide/types.ts";
import { bold, INDENT, inked, paragraph, quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { measure, shorten } from "../../ui/text/cells.ts";
import { type DiffItem, shortenPath } from "../../ui/text/diff.ts";
import type { Line } from "../../ui/types.ts";
import { row } from "../conversation/rows.ts";
import type { Row } from "../diff/rows.ts";
import { count } from "../format.ts";
import { markdownLines } from "./parts.ts";

/** What a row of the guide itself is. Rows of files stay what they are. */
export type Spot =
  | { readonly kind: "stop"; readonly stop: number }
  | { readonly kind: "excerpt"; readonly excerpt: GuideExcerpt }
  | { readonly kind: "question"; readonly title: string; readonly text: string }
  /** A file that stands at an earlier stop. */
  | { readonly kind: "elsewhere"; readonly file: string }
  /** A note whose line is not in the changes. */
  | { readonly kind: "note"; readonly note: GuideNote }
  | { readonly kind: "rest" };

export interface Tour {
  readonly rows: ReadonlyArray<Row>;
  readonly spots: ReadonlyMap<string, Spot>;
  /** Files as they stand here. */
  readonly order: ReadonlyArray<string>;
  /** Which stop a file stands at. Not there: no stop names it. */
  readonly stopOf: ReadonlyMap<string, number>;
}

type File = Pick<DiffFile, "id" | "path">;
export interface TourParts {
  readonly guide: Guide;
  /** What to say about an older guide besides that. */
  readonly older: string;
  /** All rows of the changes, by file. */
  readonly rows: ReadonlyArray<Row>;
  readonly files: ReadonlyArray<File>;
  /** Empty while a file was not read. */
  readonly itemsOf: (id: string) => ReadonlyArray<DiffItem>;
  readonly width: number;
}

const KINDS: Readonly<Record<NonNullable<GuideStop["attention"]>["kind"], string>> = {
  tradeoff: "Trade-off",
  contract: "Contract",
  product: "Product",
  risk: "Risk",
  accessibility: "Accessibility",
};
/** No path begins like this, so a row of the guide is never taken for one of a file. */
const OWN = "\0guide:";
const GONE = "not in the changes";
const EMPTY: Line = { spans: [] };
const nameOf = (path: string) => path.split("/").at(-1)!;

/** `2A`: every stop begins with A again, and its notes can stand at the file of another. */
export const markOf = (stop: number, { mark }: GuideNote) => `${stop + 1}${mark}`;

/** The first line of the changes that an excerpt shows, or -1. */
export const excerptAt = (
  items: ReadonlyArray<DiffItem>,
  { side, start, end }: Pick<GuideExcerpt, "side" | "start" | "end">,
): number =>
  items.findIndex((item) => {
    if (item.kind === "hunk" || item.kind === "note") return false;
    const line = side === "old" ? item.before : item.after;
    const isOther = item.kind === (side === "old" ? "added" : "removed");
    return !isOther && line !== null && line >= start && line <= end;
  });

/** Every file stands once: at the first stop that lists it, else at the first that shows a part of it. */
function placeFiles(guide: Guide, files: ReadonlyArray<File>) {
  const byPath = new Map(files.map((file) => [file.path, file.id]));
  const stopOf = new Map<string, number>();
  const at: Array<Array<string>> = guide.stops.map(() => []);
  const put = (path: string, stop: number) => {
    const id = byPath.get(path);
    if (id === undefined || stopOf.has(id)) return;
    stopOf.set(id, stop);
    at[stop]!.push(id);
  };
  guide.stops.forEach((stop, index) => stop.files.forEach(({ path }) => put(path, index)));
  guide.stops.forEach((stop, index) =>
    [...stop.excerpts, ...stop.notes].forEach(({ path }) => put(path, index)),
  );
  return { byPath, stopOf, at };
}

/** `range` on one row: the lines, then what they are about as far as it fits. */
function excerptLine(
  { path, side, start, end, caption }: GuideExcerpt,
  gone: boolean,
  width: number,
) {
  const lines = start === end ? `${start}` : `${start}-${end}`;
  const where = `${nameOf(path)} ${lines}${side === "old" ? " before" : ""}`;
  const right = gone ? [quiet(GONE)] : [];
  const free = width - INDENT - (gone ? GONE.length + 2 : 1);
  const name = shorten(where, Math.max(8, free));
  const room = free - measure(name) - 2;
  return row(
    null,
    [
      { text: name, ...(gone && { style: QUIET }) },
      quiet(room < 6 ? "" : `  ${shorten(caption, room)}`),
    ],
    right,
  );
}

export function byGuide({ guide, older, rows, files, itemsOf, width }: TourParts): Tour {
  const { byPath, stopOf, at } = placeFiles(guide, files);
  const all: Array<Row> = [];
  const spots = new Map<string, Spot>();
  const passed = (line: Line) =>
    all.push({ file: "", item: null, comment: null, line, passed: true });
  const put = (key: string, spot: Spot, lines: ReadonlyArray<Line>) => {
    const file = `${OWN}${key}`;
    spots.set(file, spot);
    for (const line of lines) all.push({ file, item: null, comment: null, line });
  };

  const own = new Map<string, Array<Row>>();
  for (const each of rows) {
    if (each.file === "") {
      all.push(each);
      continue;
    }
    const known = own.get(each.file);
    if (known) known.push(each);
    // The empty row between two files is set again below.
    else if (!each.passed) own.set(each.file, [each]);
  }
  const order: Array<string> = [];
  let isAfterOpen = false;
  const putFile = (id: string, note: string | null) => {
    const [heading, ...others] = own.get(id) ?? [];
    if (!heading) return;
    while (others.at(-1)?.passed && others.at(-1)!.line.spans.length === 0) others.pop();
    order.push(id);
    if (isAfterOpen || others.length > 0) passed(EMPTY);
    all.push(heading);
    if (note !== null) for (const line of paragraph([quiet(note)], width)) passed(line);
    for (const each of others) all.push(each);
    isAfterOpen = others.length > 0;
  };

  const by = `An agent wrote this guide (${guide.modelLabel}) for ${guide.headSha.slice(0, 7)}.`;
  for (const line of paragraph([quiet(by)], width)) passed(line);
  if (guide.stale)
    for (const line of paragraph(`Somebody pushed since, so lines may have moved.${older}`, width, {
      style: { ink: "woke" },
    }))
      passed(line);

  guide.stops.forEach((stop, index) => {
    const { title, summary, attention, excerpts, questions, notes } = stop;
    passed(EMPTY);
    put(`${index}`, { kind: "stop", stop: index }, [
      ...paragraph([quiet(`${index + 1} of ${guide.stops.length}  `), bold(title)], width),
      ...markdownLines(summary, width),
      ...(attention
        ? paragraph(
            [
              inked(`${KINDS[attention.kind]}: `, "needs", { bold: true }),
              inked(attention.note, "needs"),
            ],
            width,
            { symbol: icon("approval") },
          )
        : []),
    ]);
    const isGone = (path: string, side: "new" | "old", start: number, end: number) => {
      const id = byPath.get(path);
      if (id === undefined) return true;
      const items = itemsOf(id);
      return items.length > 0 && excerptAt(items, { side, start, end }) < 0;
    };
    excerpts.forEach((excerpt, number) => {
      const gone = isGone(excerpt.path, excerpt.side, excerpt.start, excerpt.end);
      put(`${index}:excerpt:${number}`, { kind: "excerpt", excerpt }, [
        excerptLine(excerpt, gone, width),
      ]);
    });
    notes.forEach((note, number) => {
      if (!isGone(note.path, "new", note.line, note.line)) return;
      put(`${index}:note:${number}`, { kind: "note", note }, [
        ...paragraph([quiet(`${markOf(index, note)}  `), bold(note.title)], width),
        ...markdownLines(note.text, width),
        ...paragraph([quiet(`Line ${note.line} of ${nameOf(note.path)} is ${GONE}.`)], width),
      ]);
    });
    questions.forEach((text, number) =>
      put(
        `${index}:question:${number}`,
        { kind: "question", title, text },
        paragraph(text, width, { symbol: quiet("?") }),
      ),
    );
    for (const { path } of stop.files) {
      const id = byPath.get(path);
      const stands = id === undefined ? undefined : stopOf.get(id);
      if (stands === index) continue;
      const words = id === undefined ? `  ${GONE}` : `  stands at stop ${stands! + 1}`;
      const line = row(null, [
        quiet(`${shortenPath(path, Math.max(8, width - INDENT - words.length - 1))}${words}`),
      ]);
      if (id === undefined) passed(line);
      else put(`${index}:file:${id}`, { kind: "elsewhere", file: id }, [line]);
    }
    isAfterOpen = true;
    const noteOf = new Map(stop.files.map(({ path, note }) => [byPath.get(path), note]));
    for (const id of at[index]!) putFile(id, noteOf.get(id) ?? null);
  });

  const rest = files.filter(({ id }) => !stopOf.has(id));
  if (rest.length > 0) {
    passed(EMPTY);
    put(
      "rest",
      { kind: "rest" },
      paragraph([bold("Not in the guide"), quiet(`  ${count(rest.length, "file")}`)], width),
    );
    isAfterOpen = true;
    for (const { id } of rest) putFile(id, null);
  }
  return { rows: all, spots, order, stopOf };
}
