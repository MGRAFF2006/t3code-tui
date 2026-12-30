/** A file on its way to the screen: loaded, found where a text only gave its name, and turned into rows. */
import type { WorkspaceFile } from "../../client/areas/files/types.ts";
import type { Failure, ThreadRef } from "../../client/types.ts";
import { createMarkdown, createText } from "../../ui/text/markdown.ts";
import type { Line } from "../../ui/types.ts";
import type { Comment } from "../diff/comments.ts";
import type { App } from "../types.ts";
import { isFormatted, isPng, markdownOf } from "./kinds.ts";
import type { Target } from "./page.ts";
import { createTextRows } from "./text.ts";

/** A larger picture would hold up the keys on its way to the terminal. */
const LARGEST_PICTURE = 4_000_000;
const COMMENT_INDENT = 7;

export interface Loaded {
  readonly file: WorkspaceFile;
  readonly png: Uint8Array | null;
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

async function picture(app: App, ref: ThreadRef, path: string): Promise<Uint8Array | null> {
  const small = await app.client.readFileBytes(ref, path);
  if (small.ok) return small.bytes;
  const address = await app.client.fileAddress(ref, path, "look");
  if (!address.ok) return null;
  try {
    // oxlint-disable-next-line effecttsgo/global-fetch -- a signed address, outside of any Effect runtime
    const response = await fetch(address.url, { redirect: "error" });
    if (!response.ok || Number(response.headers.get("content-length")) > LARGEST_PICTURE)
      return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
}

export async function loadFile(app: App, ref: ThreadRef, target: Target): Promise<Found> {
  const { client } = app;
  let { path } = target;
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
  const png = file.text === null && isPng(file.path) ? await picture(app, ref, file.path) : null;
  return {
    ok: true,
    loaded: {
      file,
      png,
      canFormat: file.text !== null && file.text !== "" && isFormatted(file.path),
    },
  };
}

function commentRows(comments: ReadonlyArray<Comment>, width: number): ReadonlyArray<Row> {
  const indent = { text: " ".repeat(COMMENT_INDENT) };
  return comments.flatMap(({ text }, comment) =>
    [
      { spans: [{ text: "You, goes with your next message", style: { ink: "woke" as const } }] },
      ...createText("", text, { gutter: 0 }).lines(Math.max(10, width - COMMENT_INDENT)),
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
  { file, png, canFormat }: Loaded,
  formatted: boolean,
  ready: () => void,
): Content {
  if (file.text === null) return { kind: png ? "picture" : "other", ...NOTHING };
  if (canFormat && formatted) {
    const block = createMarkdown("file", { gutter: 3 });
    block.update("Loading");
    void markdownOf(file.path, file.text).then((text) => {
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
