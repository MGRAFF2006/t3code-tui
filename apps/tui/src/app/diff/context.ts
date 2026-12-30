/** Lines around the changes, taken from the file as it is now. A patch only brings three of them. Pure. */

interface Hunk {
  before: number;
  after: number;
  readonly heading: string;
  readonly lines: Array<string>;
}

const HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/u;

function readHunks(patch: string): { readonly head: string; readonly hunks: Array<Hunk> } {
  const lines = patch.split("\n");
  const first = lines.findIndex((line) => HEADER.test(line));
  if (first < 0) return { head: patch, hunks: [] };
  const hunks: Array<Hunk> = [];
  let left = 0;
  let right = 0;
  for (const line of lines.slice(first)) {
    const header = left <= 0 && right <= 0 ? HEADER.exec(line) : null;
    if (header) {
      left = Number(header[2] ?? 1);
      right = Number(header[4] ?? 1);
      hunks.push({
        before: Number(header[1]),
        after: Number(header[3]),
        heading: header[5] ?? "",
        lines: [],
      });
      continue;
    }
    const hunk = hunks.at(-1);
    if (!hunk || (left <= 0 && right <= 0 && !line.startsWith("\\"))) continue;
    hunk.lines.push(line);
    if (line.startsWith("+")) right -= 1;
    else if (line.startsWith("-")) left -= 1;
    else if (!line.startsWith("\\")) {
      left -= 1;
      right -= 1;
    }
  }
  return { head: lines.slice(0, first).join("\n"), hunks };
}

const count = (hunk: Hunk, without: "+" | "-") =>
  hunk.lines.filter((line) => !line.startsWith(without) && !line.startsWith("\\")).length;

/** Whether every line of the patch that should be in the file still stands where the patch says. */
function fits(hunks: ReadonlyArray<Hunk>, file: ReadonlyArray<string>): boolean {
  return hunks.every((hunk) => {
    let at = hunk.after - 1;
    return hunk.lines.every((line) => {
      if (line.startsWith("-") || line.startsWith("\\")) return true;
      const same = file[at]?.replace(/\r$/u, "") === line.slice(1).replace(/\r$/u, "");
      at += 1;
      return same;
    });
  });
}

/** How many more lines stand above each part, by its place in the patch, and below the last one. */
export interface More {
  readonly above: ReadonlyMap<number, number>;
  readonly below: number;
}
export const NO_MORE: More = { above: new Map(), below: 0 };
export const WHOLE = Number.MAX_SAFE_INTEGER;

/** The patch with more lines around its parts, or null when the file is not the one the patch is about any more. */
export function withMore(
  patch: string,
  text: string,
  more: More,
): { readonly patch: string; readonly parts: ReadonlyArray<number> } | null {
  const { head, hunks } = readHunks(patch);
  const file = text.split("\n");
  if (file.at(-1) === "") file.pop();
  if (hunks.length === 0 || !fits(hunks, file)) return null;
  const parts: Array<Hunk> = [];
  /** Which part of the patch each shown one begins with. Parts that met are one now. */
  const origins: Array<number> = [];
  hunks.forEach((hunk, index) => {
    const previous = parts.at(-1);
    // A part without new lines names the line before it.
    const start = count(hunk, "-") === 0 ? hunk.after + 1 : hunk.after;
    const end = previous ? previous.after + count(previous, "-") : 1;
    const gap = Math.max(0, start - end);
    const added = Math.min(gap, more.above.get(index) ?? 0);
    const lines = file.slice(start - 1 - added, start - 1).map((line) => ` ${line}`);
    if (previous && added === gap) previous.lines.push(...lines, ...hunk.lines);
    else {
      origins.push(index);
      parts.push({
        before: hunk.before - added,
        after: hunk.after - added,
        heading: added > 0 ? "" : hunk.heading,
        lines: [...lines, ...hunk.lines],
      });
    }
  });
  const last = parts.at(-1)!;
  if (!last.lines.at(-1)?.startsWith("\\")) {
    const end = last.after - 1 + count(last, "-");
    last.lines.push(...file.slice(end, end + more.below).map((line) => ` ${line}`));
  }
  const lines = [
    head,
    ...parts.flatMap((part) => [
      `@@ -${part.before},${count(part, "+")} +${part.after},${count(part, "-")} @@ ${part.heading}`.trimEnd(),
      ...part.lines,
    ]),
    "",
  ];
  return { patch: lines.join("\n"), parts: origins };
}
