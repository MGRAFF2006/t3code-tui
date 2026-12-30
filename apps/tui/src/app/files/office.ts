/**
 * The words of Office, OpenDocument and EPUB files as Markdown: headings, paragraphs, lists and tables. Pictures, layout
 * and formulas are left out; the browser shows those.
 */
import type { XmlNode } from "@t3tools/client-runtime/xml-document";
import { unzip } from "./unzip.ts";

const LARGEST = 8 * 1024 * 1024;
const MOST_ROWS = 300;
const MOST_COLUMNS = 20;

type Xml = (source: string) => XmlNode | null;

/** Without the namespace, which the parser writes in front. */
const localOf = (name: string) => name.replace(/^(?:\{[^}]*\}|[^:]*:)/u, "");
const attribute = (node: XmlNode, name: string) =>
  Object.entries(node.attrs).find(([key]) => localOf(key) === name)?.[1];
const inside = (node: XmlNode, name: string): ReadonlyArray<XmlNode> =>
  node.children.filter((child) => localOf(child.name) === name);
const find = (node: XmlNode, name: string): XmlNode | null => {
  for (const child of node.children) {
    if (localOf(child.name) === name) return child;
    const deeper = find(child, name);
    if (deeper) return deeper;
  }
  return null;
};
const all = (node: XmlNode, name: string): ReadonlyArray<XmlNode> =>
  node.children.flatMap((child) => (localOf(child.name) === name ? [child] : all(child, name)));

export const plain = (text: string) => text.replace(/([\\`*_[\]<|])/gu, "\\$1");
const heading = (level: number, text: string) =>
  `${"#".repeat(Math.max(1, Math.min(6, level)))} ${text}`;

export function table(rows: ReadonlyArray<ReadonlyArray<string>>): string {
  const kept = rows.slice(0, MOST_ROWS).map((row) => row.slice(0, MOST_COLUMNS));
  const width = Math.max(0, ...kept.map((row) => row.length));
  if (width === 0) return "";
  const line = (cells: ReadonlyArray<string>) =>
    `| ${Array.from({ length: width }, (_, index) =>
      plain(cells[index] ?? "")
        .replace(/\s+/gu, " ")
        .trim(),
    ).join(" | ")} |`;
  const [head = [], ...body] = kept;
  const rest = rows.length - kept.length;
  return [
    line(head),
    line(Array.from({ length: width }, () => "---")).replaceAll("\\", ""),
    ...body.map(line),
    ...(rest > 0 ? ["", `… ${rest} more rows`] : []),
  ].join("\n");
}

const BREAKS: Readonly<Record<string, string>> = {
  tab: "\t",
  br: "\n",
  cr: "\n",
  "line-break": "\n",
};
/** Everything a person would read in here, in one line of thought. */
function words(node: XmlNode, skip: ReadonlySet<string> = new Set()): string {
  const name = localOf(node.name);
  if (skip.has(name)) return "";
  const known = BREAKS[name];
  if (known !== undefined) return known;
  if (name === "s") return " ".repeat(Number(attribute(node, "c") ?? 1));
  return node.text + node.children.map((child) => words(child, skip)).join("");
}

/** In Office files only `t` holds words. Everything between the elements is layout of the file. */
function run(node: XmlNode): string {
  const name = localOf(node.name);
  if (name === "t") return words(node);
  return BREAKS[name] ?? node.children.map(run).join("");
}

const SKIPPED = new Set([
  "instrText",
  "delText",
  "script",
  "style",
  "head",
  "annotation",
  "tracked-changes",
]);

function wordDocument(root: XmlNode): string {
  const body = find(root, "body") ?? root;
  const block = (node: XmlNode): ReadonlyArray<string> => {
    const name = localOf(node.name);
    if (name === "tbl")
      return [
        table(
          inside(node, "tr").map((row) =>
            inside(row, "tc").map((cell) => all(cell, "p").map(run).join(" ")),
          ),
        ),
      ];
    if (name !== "p") return node.children.flatMap(block);
    const text = run(node);
    if (text.trim() === "") return [];
    const style = find(node, "pStyle");
    const level = /(?:heading|überschrift|berschrift|title)\s*(\d?)/iu.exec(
      (style && attribute(style, "val")) ?? "",
    );
    if (level) return [heading(Number(level[1] || 1), plain(text))];
    // A list by the style of its paragraphs, or by numbers of its own.
    const isItem = /^list(?!paragraph)/iu.test((style && attribute(style, "val")) ?? "");
    return [isItem || find(node, "numPr") ? `- ${plain(text)}` : plain(text)];
  };
  return joined(body.children.flatMap(block));
}

/** List items stand together, everything else has an empty line before it. */
const joined = (blocks: ReadonlyArray<string>) =>
  blocks
    .filter((block) => block !== "")
    .map((block, index, rows) =>
      index === 0
        ? block
        : block.startsWith("- ") && rows[index - 1]!.startsWith("- ")
          ? `\n${block}`
          : `\n\n${block}`,
    )
    .join("");

function openCells(row: XmlNode): ReadonlyArray<string> {
  return inside(row, "table-cell").flatMap((cell) => {
    const text = all(cell, "p")
      .map((each) => words(each, SKIPPED))
      .join(" ");
    const times = Number(attribute(cell, "number-columns-repeated") ?? 1);
    // Empty cells are repeated to the end of the sheet.
    return Array.from(
      { length: text === "" ? Math.min(times, 1) : Math.min(times, MOST_COLUMNS) },
      () => text,
    );
  });
}
const openTable = (node: XmlNode) =>
  table(
    all(node, "table-row")
      .map(openCells)
      .filter((row) => row.some((cell) => cell !== "")),
  );

function openDocument(root: XmlNode): string {
  const body = find(root, "body") ?? root;
  const block = (node: XmlNode): ReadonlyArray<string> => {
    const name = localOf(node.name);
    if (name === "h")
      return [heading(Number(attribute(node, "outline-level") ?? 1), plain(words(node, SKIPPED)))];
    if (name === "p") return [plain(words(node, SKIPPED))].filter((text) => text.trim() !== "");
    if (name === "list-item")
      return [
        `- ${plain(
          all(node, "p")
            .map((each) => words(each, SKIPPED))
            .join(" "),
        )}`,
      ];
    if (name === "table") {
      const title = attribute(node, "name");
      return [
        ...(title && localOf(body.children[0]?.name ?? "") === "spreadsheet"
          ? [heading(2, plain(title))]
          : []),
        openTable(node),
      ];
    }
    if (name === "page")
      return [
        heading(2, plain(attribute(node, "name") ?? "Slide")),
        ...node.children.flatMap(block),
      ];
    return SKIPPED.has(name) || name === "notes" ? [] : node.children.flatMap(block);
  };
  return joined(body.children.flatMap(block));
}

const BLOCK =
  /^(?:h[1-6]|p|div|section|article|main|header|footer|nav|figure|ol|ul|dl|li|table|pre|blockquote|aside)$/iu;
const holdsBlocks = (node: XmlNode): boolean =>
  node.children.some((child) => BLOCK.test(localOf(child.name)) || holdsBlocks(child));

function pageOf(root: XmlNode): string {
  const body = find(root, "body") ?? root;
  const text = (node: XmlNode) => plain(words(node, SKIPPED).replace(/\s+/gu, " ").trim());
  const block = (node: XmlNode): ReadonlyArray<string> => {
    const name = localOf(node.name).toLowerCase();
    const level = /^h([1-6])$/u.exec(name);
    if (level) return [heading(Number(level[1]), text(node))];
    if (name === "table")
      return [
        table(all(node, "tr").map((row) => row.children.map((cell) => words(cell, SKIPPED)))),
      ];
    if (name === "li") return [`- ${text(node)}`];
    if (name === "pre") return [`\`\`\`\n${words(node, SKIPPED)}\n\`\`\``];
    if (name === "p" || name === "blockquote" || name === "dt" || name === "dd")
      return [text(node)];
    if (SKIPPED.has(name)) return [];
    // A box around other blocks, or words of its own.
    return holdsBlocks(node) ? node.children.flatMap(block) : [text(node)];
  };
  return joined(body.children.flatMap(block));
}

const columnOf = (reference: string) =>
  [...(/^[A-Z]+/u.exec(reference)?.[0] ?? "A")].reduce(
    (sum, letter) => sum * 26 + letter.charCodeAt(0) - 64,
    0,
  ) - 1;

function sheetRows(
  sheet: XmlNode,
  shared: ReadonlyArray<string>,
): ReadonlyArray<ReadonlyArray<string>> {
  return all(sheet, "row").map((row) => {
    const cells: Array<string> = [];
    for (const cell of inside(row, "c")) {
      const kind = attribute(cell, "t");
      const value = inside(cell, "v")
        .map((each) => words(each))
        .join("");
      const at = columnOf(attribute(cell, "r") ?? "");
      if (at >= MOST_COLUMNS) break;
      while (cells.length < at) cells.push("");
      cells.push(
        kind === "s"
          ? (shared[Number(value)] ?? "")
          : kind === "inlineStr"
            ? all(cell, "t")
                .map((each) => words(each))
                .join("")
            : kind === "b"
              ? value === "1"
                ? "TRUE"
                : "FALSE"
              : // A program that wrote the file may have left the sum to whoever opens it.
                value ||
                inside(cell, "f")
                  .map((each) => `=${words(each)}`)
                  .join(""),
      );
    }
    return cells;
  });
}

/** `../media/x` seen from a file. */
const resolve = (from: string, to: string) => {
  const parts = to.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of to.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
};

const byNumber = (one: string, other: string) =>
  Number(/(\d+)\.xml$/u.exec(one)?.[1]) - Number(/(\d+)\.xml$/u.exec(other)?.[1]);

function notebook(text: string): string | null {
  try {
    const { cells, metadata } = JSON.parse(text) as {
      readonly cells: ReadonlyArray<{
        readonly cell_type: string;
        readonly source: string | ReadonlyArray<string>;
        readonly outputs?: ReadonlyArray<{ readonly text?: string | ReadonlyArray<string> }>;
      }>;
      readonly metadata?: { readonly language_info?: { readonly name?: string } };
    };
    const whole = (source: string | ReadonlyArray<string> | undefined) =>
      typeof source === "string" ? source : (source ?? []).join("");
    const fence = (body: string, language = "") =>
      `\`\`\`\`${language}\n${body.trimEnd()}\n\`\`\`\``;
    return cells
      .flatMap(({ cell_type: kind, source, outputs = [] }) =>
        kind === "markdown"
          ? [whole(source)]
          : [
              fence(whole(source), kind === "code" ? metadata?.language_info?.name : ""),
              ...outputs
                .map(({ text }) => whole(text))
                .filter(Boolean)
                .map((text) => fence(text)),
            ],
      )
      .join("\n\n");
  } catch {
    return null;
  }
}

export const hasWords = (path: string) => /\.(?:docx|xlsx|pptx|odt|ods|odp|epub)$/iu.test(path);
export const notebookText = notebook;

/** null when it cannot be read as such a file. */
export async function readWords(
  path: string,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<string | null> {
  const [{ tryParseXmlFast }, opened] = await Promise.all([
    import("@t3tools/client-runtime/xml-document"),
    unzip(bytes),
  ]);
  if (!opened.ok) return null;
  const files = new Map(opened.entries.map((entry) => [entry.path, entry.bytes]));
  const parse: Xml = (source) =>
    source.length > LARGEST ? null : tryParseXmlFast(source.replace(/<!DOCTYPE[^>[]*>/iu, " "));
  const read = (name: string) => {
    const found = files.get(name);
    return found ? parse(new TextDecoder().decode(found)) : null;
  };
  const ending = /\.([^.]+)$/u.exec(path)?.[1]?.toLowerCase();
  if (ending === "docx") {
    const root = read("word/document.xml");
    return root && wordDocument(root);
  }
  if (ending === "odt" || ending === "ods" || ending === "odp") {
    const root = read("content.xml");
    return root && openDocument(root);
  }
  if (ending === "pptx") {
    const slides = [...files.keys()]
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/u.test(name))
      .toSorted(byNumber);
    return joined(
      slides.flatMap((name, index) => {
        const root = read(name);
        const texts = root
          ? all(root, "p")
              .map((each) => plain(run(each)))
              .filter((text) => text.trim() !== "")
          : [];
        return [
          heading(2, `${index + 1}. ${texts[0] ?? ""}`),
          ...texts.slice(1).map((text) => `- ${text}`),
        ];
      }),
    );
  }
  if (ending === "xlsx") {
    const strings = read("xl/sharedStrings.xml");
    const shared = strings
      ? inside(find(strings, "sst") ?? strings, "si").map((each) =>
          all(each, "t")
            .map((each) => words(each))
            .join(""),
        )
      : [];
    const book = read("xl/workbook.xml");
    const links = read("xl/_rels/workbook.xml.rels");
    const targets = new Map(
      (links ? all(links, "Relationship") : []).map((link) => [
        attribute(link, "Id"),
        attribute(link, "Target") ?? "",
      ]),
    );
    return (
      book &&
      joined(
        all(book, "sheet").flatMap((each) => {
          const target = targets.get(attribute(each, "id"));
          const root = target === undefined ? null : read(resolve("xl/workbook.xml", target));
          return [
            heading(2, plain(attribute(each, "name") ?? "")),
            ...(root ? [table(sheetRows(root, shared))] : []),
          ];
        }),
      )
    );
  }
  const container = read("META-INF/container.xml");
  const main = container && find(container, "rootfile");
  const packagePath = main && attribute(main, "full-path");
  const book = packagePath ? read(packagePath) : null;
  if (!packagePath || !book) return null;
  const items = new Map(
    all(book, "item").map((item) => [attribute(item, "id"), attribute(item, "href") ?? ""]),
  );
  const chapters = all(book, "itemref").flatMap((each) => {
    const target = items.get(attribute(each, "idref"));
    const root =
      target === undefined ? null : read(resolve(packagePath, decodeURIComponent(target)));
    return root ? [pageOf(root)] : [];
  });
  return chapters.length === 0 ? null : joined(chapters);
}
