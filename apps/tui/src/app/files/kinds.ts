import { notebookText } from "./office.ts";

/** What can be done with a file, by its ending. Only a hint: whether it is text the machine decides by its bytes. */
const endingOf = (path: string) => /\.([^./]+)$/u.exec(path)?.[1]?.toLowerCase() ?? "";

const BROWSER: ReadonlyArray<readonly [endings: string, name: string]> = [
  ["png jpg jpeg gif webp avif bmp ico svg heic heif tif tiff", "Picture"],
  ["pdf", "PDF"],
  ["html htm", "Web page"],
  ["mp4 mov webm mkv m4v avi", "Video"],
  ["mp3 wav ogg oga opus m4a flac aac", "Sound"],
  ["docx doc odt rtf", "Document"],
  ["xlsx xls ods", "Spreadsheet"],
  ["pptx ppt odp", "Presentation"],
  ["epub", "Book"],
  ["zip jar tar gz tgz dmg", "Archive"],
  ["sqlite sqlite3 db", "Database"],
  ["ttf otf woff woff2", "Font"],
];

/** `PDF`, or null for what has no name of its own. */
export function kindName(path: string): string | null {
  const ending = endingOf(path);
  return BROWSER.find(([endings]) => endings.split(" ").includes(ending))?.[1] ?? null;
}
export const isArchive = (path: string) => /^(?:zip|jar)$/u.test(endingOf(path));
export const isPng = (path: string) => endingOf(path) === "png";
/** What reads better laid out than as it is written. */
export const isFormatted = (path: string) =>
  /^(?:md|markdown|mdown|mkd|mdx|csv|tsv|ipynb)$/u.test(endingOf(path));

const MOST_ROWS = 1_000;

/** A table of values as Markdown, or the Markdown itself. */
export async function markdownOf(path: string, text: string): Promise<string> {
  const ending = endingOf(path);
  if (ending === "ipynb") return notebookText(text) ?? text;
  if (ending !== "csv" && ending !== "tsv") return text.replace(/^---\n[\s\S]*?\n---\n/u, "");
  const { parseDelimitedPreview } = await import("@t3tools/shared/delimitedPreview");
  const { rows } = parseDelimitedPreview(text, ending === "tsv" ? "\t" : ",", {
    maxRows: MOST_ROWS,
  });
  const [head = [], ...body] = rows;
  const line = (cells: ReadonlyArray<string>) =>
    `| ${cells.map((cell) => cell.replace(/([\\`*_[\]<|])/gu, "\\$1").replace(/\s*\n\s*/gu, " ")).join(" | ")} |`;
  return [line(head), line(head.map(() => "---")), ...body.map(line)].join("\n");
}

const UNITS = ["bytes", "kB", "MB", "GB"];
export function sizeOf(bytes: number): string {
  let size = bytes;
  let unit = 0;
  while (size >= 1_000 && unit < UNITS.length - 1) {
    size /= 1_000;
    unit += 1;
  }
  return `${unit === 0 || size >= 100 ? Math.round(size) : size.toFixed(1)} ${UNITS[unit]}`;
}
