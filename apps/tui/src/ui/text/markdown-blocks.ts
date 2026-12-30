/** Markdown source to blocks. Follows CommonMark and GitHub where a terminal can show the difference. */

export type Align = "left" | "right" | "center";

export type Node = (
  | { readonly kind: "paragraph"; readonly text: string }
  | { readonly kind: "heading"; readonly level: number; readonly text: string }
  | { readonly kind: "code"; readonly language: string; readonly lines: ReadonlyArray<string> }
  | { readonly kind: "rule" }
  /** A formula of its own, between `$$`. `lines` are those of the source. */
  | { readonly kind: "formula"; readonly tex: string; readonly lines: ReadonlyArray<string> }
  | {
      readonly kind: "quote";
      readonly alert: string | null;
      readonly children: ReadonlyArray<Node>;
    }
  /** Lists have no node of their own: a long one that is still growing costs only its last item. */
  | { readonly kind: "item"; readonly marker: string; readonly children: ReadonlyArray<Node> }
  | {
      readonly kind: "table";
      readonly head: ReadonlyArray<string>;
      readonly align: ReadonlyArray<Align>;
      readonly rows: ReadonlyArray<ReadonlyArray<string>>;
    }
) & {
  /** Index of the first line. */
  readonly line: number;
  /** An empty line stood before it. */
  readonly spaced: boolean;
};

export interface ParseOptions {
  /** The last line may still grow. */
  readonly open: boolean;
  /** Collects `[label]: address`. */
  readonly references: Map<string, string>;
  /** How many lists and quotes are around it. */
  readonly depth?: number;
}

const DEEPEST = 12;

const FENCE = /^( {0,3})(`{3,}(?=[^`]*$)|~{3,})[ \t]*(\S*)/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}>/;
const ITEM = /^( *)([-*+]|\d{1,9}[.)])(?:( +)(.*)|$)/;
const TASK = /^\[([ xX])\][ \t]+(?=\S)/;
const DELIMITERS = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const DEFINITION =
  /^ {0,3}\[([^\][]+)\]:[ \t]*<?([^\s<>]+)>?(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/;
const UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
const COMMENT = /^ {0,3}<!--/;
const ALERT = /^\[!(note|tip|important|warning|caution)\][ \t]*$/i;
/** What could still become the start of something else once more text arrives. */
const UNDECIDED = /^[ \t]*(?:#{1,6}|[-+=*_~`|>]{1,3}|\d{1,9}[.)]?|\[[ xX]?\]?)[ \t]*$/;

const isBlank = (line: string) => /^[ \t]*$/.test(line);
const indentOf = (line: string) => line.length - line.trimStart().length;

function cells(line: string): Array<string> {
  const found: Array<string> = [];
  let cell = "";
  let code = false;
  const row = line.trim().replace(/^\|/, "");
  for (let i = 0; i < row.length; i++) {
    const char = row[i]!;
    if (char === "\\" && row[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (char === "|" && !code) {
      found.push(cell.trim());
      cell = "";
    } else {
      if (char === "`") code = !code && row.includes("`", i + 1);
      cell += char;
    }
  }
  if (cell.trim() !== "") found.push(cell.trim());
  return found;
}

const isTable = (line: string, next: string | undefined) =>
  line.includes("|") &&
  next !== undefined &&
  DELIMITERS.test(next) &&
  (next.includes("|") || cells(line).length === 1) &&
  cells(line).length === cells(next).length;

/** A line that ends a paragraph above it. */
function starts(line: string, next: string | undefined): boolean {
  if (FENCE.test(line) || QUOTE.test(line) || RULE.test(line) || HEADING.test(line)) return true;
  const item = ITEM.exec(line);
  if (item !== null && item[1]!.length < 4 && item[4])
    return !/\d/.test(item[2]!) || /^1[.)]$/.test(item[2]!);
  return isTable(line, next) || COMMENT.test(line);
}

/** `lines` hold no line breaks. Tabs at the start count as four spaces. */
export function parseBlocks(source: ReadonlyArray<string>, options: ParseOptions): Array<Node> {
  const lines = source.map((line) => {
    const spaced =
      line.startsWith("\t") || line.startsWith(" ")
        ? line.replace(/^[ \t]+/, (space) => space.replaceAll("\t", "    "))
        : line;
    // A tab behind a list marker reaches to the next multiple of four.
    return spaced.includes("\t")
      ? spaced.replace(/^( *(?:[-*+]|\d{1,9}[.)]))\t/, (_, mark: string) =>
          mark.padEnd((Math.floor(mark.length / 4) + 1) * 4),
        )
      : spaced;
  });
  const nodes: Array<Node> = [];
  const depth = (options.depth ?? 0) + 1;
  if (depth > DEEPEST)
    return [{ kind: "paragraph", text: lines.join("\n").trim(), line: 0, spaced: false }];
  let spaced = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const start = i;
    const last = i === lines.length - 1;
    if (isBlank(line)) {
      spaced = true;
      i++;
      continue;
    }
    const place: { readonly line: number; readonly spaced: boolean } = { line: start, spaced };
    spaced = false;

    const fence = FENCE.exec(line);
    if (fence !== null) {
      const [, indent = "", mark = "", language = ""] = fence;
      const end = new RegExp(`^ {0,3}${mark[0] === "`" ? "`" : "~"}{${mark.length},}[ \\t]*$`);
      const body: Array<string> = [];
      for (i++; i < lines.length && !end.test(lines[i]!); i++)
        body.push(source[i]!.slice(Math.min(indent.length, indentOf(lines[i]!))));
      // A closing fence that is still being written is not code.
      if (options.open && i === lines.length && /^ {0,3}(?:`+|~+)?$/.test(body.at(-1) ?? "x"))
        body.pop();
      i++;
      nodes.push({ kind: "code", language, lines: body, ...place });
      continue;
    }
    if (/^ {0,3}\$\$/u.test(line)) {
      let end = i;
      const isEnd = (at: number) =>
        lines[at]!.trimEnd()
          .slice(at === start ? line.indexOf("$$") + 2 : 0)
          .endsWith("$$");
      while (end < lines.length && !isBlank(lines[end]!) && !isEnd(end)) end++;
      if (end < lines.length && !isBlank(lines[end]!)) {
        const body = lines.slice(start, end + 1);
        const tex = body.join("\n").trim().slice(2, -2);
        nodes.push({ kind: "formula", tex, lines: body, ...place });
        i = end + 1;
        continue;
      }
    }
    if (options.open && last && UNDECIDED.test(line)) break;
    if (line.startsWith("    ")) {
      while (i < lines.length && (lines[i]!.startsWith("    ") || isBlank(lines[i]!))) i++;
      while (isBlank(lines[i - 1]!)) i--;
      const body = lines.slice(start, i).map((each) => each.slice(4));
      nodes.push({ kind: "code", language: "", lines: body, ...place });
      continue;
    }
    if (COMMENT.test(line)) {
      while (i < lines.length && !lines[i]!.includes("-->")) i++;
      i++;
      spaced = place.spaced;
      continue;
    }
    if (RULE.test(line)) {
      nodes.push({ kind: "rule", ...place });
      i++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading !== null) {
      nodes.push({ kind: "heading", level: heading[1]!.length, text: heading[2] ?? "", ...place });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const body: Array<string> = [];
      for (; i < lines.length; i++) {
        const each = lines[i]!;
        if (QUOTE.test(each)) body.push(each.replace(/^ {0,3}> ?/, ""));
        else if (isBlank(each) || isBlank(body.at(-1)!) || starts(each, lines[i + 1])) break;
        else body.push(each);
      }
      const alert = ALERT.exec(body[0]!)?.[1]?.toLowerCase() ?? null;
      const children = parseBlocks(alert === null ? body : body.slice(1), {
        ...options,
        depth,
        open: options.open && i >= lines.length,
      });
      nodes.push({ kind: "quote", alert, children, ...place });
      continue;
    }
    const item = ITEM.exec(line);
    if (item !== null) {
      const [, before = "", mark = "", space = "", rest = ""] = item;
      const content =
        before.length + mark.length + (space.length > 4 ? 1 : Math.max(1, space.length));
      const body = [space.length > 4 ? space.slice(1) + rest : rest];
      for (i++; i < lines.length; i++) {
        const each = lines[i]!;
        if (isBlank(each)) {
          let next = i;
          while (next < lines.length && isBlank(lines[next]!)) next++;
          if (
            next === lines.length ||
            indentOf(lines[next]!) < Math.min(content, before.length + 2)
          )
            break;
          body.push("");
          continue;
        }
        const indent = indentOf(each);
        if (indent >= content) body.push(each.slice(content));
        // Models often indent a nested list by two under a number, which needs three.
        else if (indent >= before.length + 2) body.push(each.slice(indent));
        else if (isBlank(body.at(-1)!) || ITEM.test(each) || starts(each, lines[i + 1])) break;
        else body.push(each.trimStart());
      }
      const task = TASK.exec(body[0]!);
      if (task !== null) body[0] = body[0]!.slice(task[0].length);
      const children = parseBlocks(body, {
        ...options,
        depth,
        open: options.open && i >= lines.length,
      });
      const marker = /\d/.test(mark) ? mark : "-";
      const box = task === null ? "" : task[1] === " " ? " [ ]" : " [x]";
      nodes.push({ kind: "item", marker: marker + box, children, ...place });
      continue;
    }
    // While it arrives, a row of cells is taken for the head of a table before its second line is there.
    const next = lines[i + 1];
    const growing =
      options.open &&
      /^ {0,3}\|.*\S/.test(line) &&
      (last || (i === lines.length - 2 && /^[ \t|:-]*$/.test(next!)));
    if (isTable(line, next) || growing) {
      const head = cells(line);
      const align = head.map((_, k): Align => {
        const mark = cells(next ?? "")[k] ?? "";
        return mark.endsWith(":") ? (mark.startsWith(":") ? "center" : "right") : "left";
      });
      const rows: Array<Array<string>> = [];
      for (i += 2; i < lines.length; i++) {
        const each = lines[i]!;
        if (isBlank(each) || (starts(each, undefined) && !each.includes("|"))) break;
        if (options.open && i === lines.length - 1 && /^[ \t|]*$/.test(each)) continue;
        const row = cells(each);
        rows.push(head.map((_, k) => row[k] ?? ""));
      }
      nodes.push({ kind: "table", head, align, rows, ...place });
      continue;
    }
    const below = /^ {0,3}\[[^\][]+\]:[ \t]*$/.test(line) ? (lines[i + 1] ?? "") : null;
    const definition = DEFINITION.exec(below === null ? line : `${line} ${below.trim()}`);
    if (definition !== null && !line.trimStart().startsWith("[^")) {
      const label = definition[1]!.toLowerCase().replace(/\s+/g, " ");
      if (!options.references.has(label)) options.references.set(label, definition[2]!);
      spaced = place.spaced;
      i += below === null ? 1 : 2;
      continue;
    }

    let level = 0;
    for (i++; i < lines.length; i++) {
      const each = lines[i]!;
      if (options.open && i === lines.length - 1 && UNDECIDED.test(each)) break;
      const underline = UNDERLINE.exec(each);
      if (underline !== null) level = underline[1]!.startsWith("=") ? 1 : 2;
      if (underline !== null || isBlank(each) || starts(each, lines[i + 1])) break;
    }
    const text = lines
      .slice(start, i)
      .map((each) => each.trimStart())
      .join("\n");
    if (level > 0) {
      nodes.push({ kind: "heading", level, text, ...place });
      i++;
    } else nodes.push({ kind: "paragraph", text, ...place });
    // The hidden last line belongs to nobody yet.
    if (options.open && i === lines.length - 1 && UNDECIDED.test(lines[i]!)) break;
  }
  return nodes;
}
