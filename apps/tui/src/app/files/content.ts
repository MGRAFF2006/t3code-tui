/** A file on its way to the screen: loaded, found where a text only gave its name, and turned into rows. */
import type { WorkspaceFile } from "../../client/areas/files/types.ts";
import type { Failure, ThreadRef } from "../../client/types.ts";
import { createMarkdown, createText } from "../../ui/text/markdown.ts";
import type { Line } from "../../ui/types.ts";
import { wordsOf } from "../diff/begun.ts";
import type { Comment } from "../diff/comments.ts";
import type { App } from "../types.ts";
import { loadBytes } from "./bytes.ts";
import { asPng, helperFor, wordsOfPdf } from "./helpers.ts";
import { isFormatted, isPng, markdownOf } from "./kinds.ts";
import { hasWords, readWords } from "./office.ts";
import type { Target } from "./page.ts";
import { createTextRows } from "./text.ts";

/** A larger picture would hold up the keys on its way to the terminal. */
const LARGEST_PICTURE = 4_000_000;
/** Reading a document stops the keyboard for a moment. */
const LARGEST_DOCUMENT = 10_000_000;
const COMMENT_INDENT = 7;

export interface Loaded {
  readonly file: WorkspaceFile;
  readonly png: Uint8Array | null;
  /** The words of a document as Markdown. */
  readonly document: string | null;
  /** Of a file that is only here, not in the workspace. */
  readonly bytes: Uint8Array | null;
  readonly canFormat: boolean;
}

export interface Row {
  readonly line: Line;
  /** Which comment of the line it belongs to. */
  readonly comment: number | null;
}

export interface Content {
  readonly kind: "text" | "formatted" | "picture" | "other";
  readonly lines: (width: number) => ReadonlyArray<string>;
  readonly rows: (
    index: number,
    width: number,
    comments: ReadonlyArray<Comment>,
  ) => ReadonlyArray<Row>;
  /** Spans before the text that find leaves alone. */
  readonly gutters: number;
}

type Found = { readonly ok: true; readonly loaded: Loaded } | Failure;

const NOT_WORDS = { document: null, canFormat: false } as const;

/** Bytes that are here already, such as those of a file in an archive. */
async function fromBytes(path: string, bytes: Uint8Array<ArrayBuffer>): Promise<Loaded> {
  // A small PDF can be without a zero byte too.
  const isText = helperFor(path) === null && !bytes.subarray(0, 8_000).includes(0);
  const text = isText ? new TextDecoder().decode(bytes) : null;
  const file: WorkspaceFile = {
    path,
    fullPath: path,
    text,
    bytes: bytes.length,
    truncated: false,
    readOnly: true,
    revision: null,
  };
  return {
    file,
    bytes,
    png:
      text !== null
        ? null
        : isPng(path)
          ? bytes.length <= LARGEST_PICTURE
            ? bytes
            : null
          : await asPng(path, bytes),
    ...(text === null && hasWords(path)
      ? { document: await readWords(path, bytes), canFormat: false }
      : text === null && helperFor(path) === "pdftotext"
        ? { document: await wordsOfPdf(bytes), canFormat: false }
        : { ...NOT_WORDS, canFormat: text !== null && text !== "" && isFormatted(path) }),
  };
}

export async function loadFile(app: App, ref: ThreadRef, target: Target): Promise<Found> {
  const { client } = app;
  let { path } = target;
  if (target.bytes) return { ok: true, loaded: await fromBytes(path, target.bytes) };
  if (path.startsWith("/")) {
    const folder = await client.folderPath(ref);
    // Inside of the folder it is one of its files, which can be changed.
    if (folder.ok && path.startsWith(`${folder.path}/`)) path = path.slice(folder.path.length + 1);
  } else path = path.replace(/^(?:\.\/)+/u, "");
  let read = await client.readFile(ref, path);
  if (!read.ok && target.named && !path.startsWith("/")) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const found = await client.findFiles(ref, name);
    const same = found.ok
      ? found.entries.filter(
          (entry) => entry.kind === "file" && `/${entry.path}`.endsWith(`/${path}`),
        )
      : [];
    if (same.length === 1) read = await client.readFile(ref, same[0]!.path);
    else if (same.length > 1)
      return { ok: false, message: `There are ${same.length} files called ${path}.` };
  }
  if (!read.ok) return read;
  const { file } = read;
  if (file.text !== null)
    return {
      ok: true,
      loaded: {
        file,
        bytes: null,
        png: null,
        document: null,
        canFormat: file.text !== "" && isFormatted(file.path),
      },
    };
  const most = isPng(file.path)
    ? LARGEST_PICTURE
    : hasWords(file.path) || helperFor(file.path) !== null
      ? LARGEST_DOCUMENT
      : 0;
  const loaded = most > 0 ? await loadBytes(app, ref, file.path, most) : null;
  if (!loaded?.ok) return { ok: true, loaded: { file, bytes: null, png: null, ...NOT_WORDS } };
  const known = await fromBytes(file.path, loaded.bytes);
  return { ok: true, loaded: { ...known, file: { ...file, bytes: loaded.bytes.length } } };
}

function commentRows(comments: ReadonlyArray<Comment>, width: number): ReadonlyArray<Row> {
  const indent = { text: " ".repeat(COMMENT_INDENT) };
  return comments.flatMap((each, comment) =>
    [
      { spans: [{ text: wordsOf(each), style: { ink: "woke" as const } }] },
      ...createText("", each.text, { gutter: 0 }).lines(Math.max(10, width - COMMENT_INDENT)),
    ].map((line: Line) => ({
      comment,
      line: {
        ...line,
        spans: [indent, ...line.spans],
        gutter: COMMENT_INDENT + (line.gutter ?? 0),
      },
    })),
  );
}

const NOTHING: Pick<Content, "lines" | "rows" | "gutters"> = {
  lines: () => [],
  rows: () => [],
  gutters: 0,
};

/** `ready` is called when something that takes time is there. */
export function contentOf(
  { file, png, document, canFormat }: Loaded,
  formatted: boolean,
  ready: () => void,
  formula?: (tex: string) => string | null,
): Content {
  if (file.text === null && document === null)
    return { kind: png ? "picture" : "other", ...NOTHING };
  if (document !== null || file.text === null || (canFormat && formatted)) {
    const block = createMarkdown("file", { gutter: 3, ...(formula && { formula }) });
    block.update("Loading");
    void (
      document === null ? markdownOf(file.path, file.text ?? "") : Promise.resolve(document)
    ).then((text) => {
      block.update(text);
      ready();
    });
    let drawn: ReadonlyArray<Line> = [];
    let texts: ReadonlyArray<string> = [];
    const lines = (width: number) => {
      const now = block.lines(width);
      if (now !== drawn || texts.length !== now.length) {
        drawn = now;
        texts = now.map((line) => line.spans.map(({ text }) => text).join(""));
      }
      return texts;
    };
    return {
      kind: "formatted",
      lines,
      rows: (index, width) => {
        lines(width);
        return [{ line: drawn[index]!, comment: null }];
      },
      gutters: 1,
    };
  }
  const text = createTextRows(file.text, file.path);
  const plain = new Map<number, ReadonlyArray<Row>>();
  let plainWidth = 0;
  return {
    kind: "text",
    lines: () => text.lines,
    rows: (index, width, comments) => {
      if (plainWidth !== width || plain.size > 2_000) plain.clear();
      plainWidth = width;
      let rows = plain.get(index);
      if (!rows) {
        rows = text.rows(index, width).map((line) => ({ line, comment: null }));
        plain.set(index, rows);
      }
      return comments.length === 0 ? rows : [...rows, ...commentRows(comments, width)];
    },
    gutters: 1,
  };
}
