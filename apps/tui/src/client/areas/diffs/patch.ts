/** Cuts a unified diff into its files. */
import type { DiffFile } from "./types.ts";

export interface PatchFile extends Omit<DiffFile, "id" | "repository"> {
  readonly text: string;
}

const ESCAPES: Readonly<Record<string, string>> = {
  n: "\n",
  t: "\t",
  r: "\r",
  '"': '"',
  "\\": "\\",
};

/** Git quotes names with special characters and writes their bytes in octal. */
function unquote(name: string): string {
  if (!name.startsWith('"')) return name.replace(/\t$/u, "");
  const bytes: Array<number> = [];
  const encoder = new TextEncoder();
  const body = /^"((?:[^"\\]|\\.)*)"/u.exec(name)?.[1] ?? "";
  for (const [part, octal, escaped] of body.matchAll(/\\([0-7]{3})|\\(.)|[^\\]+/gu)) {
    if (octal !== undefined) bytes.push(Number.parseInt(octal, 8));
    else
      bytes.push(...encoder.encode(escaped === undefined ? part : (ESCAPES[escaped] ?? escaped)));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

const side = (line: string | undefined): string | null => {
  if (line === undefined) return null;
  const name = unquote(line.slice(4));
  return name === "/dev/null" ? null : name.replace(/^[ab]\//u, "");
};

function readFile(text: string): PatchFile {
  const lines = text.split("\n");
  const firstHunk = lines.findIndex((line) => line.startsWith("@@"));
  const head = firstHunk < 0 ? lines : lines.slice(0, firstHunk);
  const value = (prefix: string) => head.find((line) => line.startsWith(prefix));
  const renamedFrom = value("rename from ");
  const renamedTo = value("rename to ");
  // Binary files and mode changes have no `+++` line; both names are the same there.
  const header = lines[0]!.slice("diff --git ".length);
  const same = header.startsWith('"')
    ? unquote(header).slice(2)
    : header.slice(2, (header.length - 1) / 2);
  const oldPath = renamedFrom ? unquote(renamedFrom.slice(12)) : side(value("--- "));
  const newPath = renamedTo ? unquote(renamedTo.slice(10)) : side(value("+++ "));
  let additions = 0;
  let deletions = 0;
  if (firstHunk >= 0)
    for (const line of lines.slice(firstHunk)) {
      if (line.startsWith("+")) additions += 1;
      else if (line.startsWith("-")) deletions += 1;
    }
  return {
    path: newPath ?? oldPath ?? same,
    previousPath: renamedFrom ? oldPath : null,
    change: renamedFrom
      ? "renamed"
      : value("new file mode")
        ? "added"
        : value("deleted file mode")
          ? "deleted"
          : "changed",
    additions,
    deletions,
    text,
  };
}

/** Lines inside a hunk always start with a space, `+`, `-` or `\`, so the header can only be a header. */
export const splitPatch = (patch: string): ReadonlyArray<PatchFile> =>
  patch
    .split(/^(?=diff --git )/mu)
    .filter((part) => part.startsWith("diff --git "))
    .map(readFile);
