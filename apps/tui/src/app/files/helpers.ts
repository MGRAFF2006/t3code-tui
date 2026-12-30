/**
 * What a program of this computer makes readable, when it is there: the words of a PDF, and a picture as PNG, the only
 * kind terminals take. The bytes can be anybody's, so the program gets them on its input, a fixed kind of file and no
 * way to open anything else.
 */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers -- starts another program, outside of any Effect runtime
import * as NodeChildProcess from "node:child_process";
import { plain } from "./office.ts";

const PATIENCE_MS = 10_000;
const MOST_OUTPUT = 16_000_000;
const WIDEST = 1_600;

const PICTURES: Readonly<Record<string, string>> = {
  jpg: "jpeg_pipe",
  jpeg: "jpeg_pipe",
  webp: "webp_pipe",
  bmp: "bmp_pipe",
  gif: "gif",
  tif: "tiff_pipe",
  tiff: "tiff_pipe",
};
const endingOf = (path: string) => /\.([^./]+)$/u.exec(path)?.[1]?.toLowerCase() ?? "";

/** Which program helps with this file, or null. */
export const helperFor = (path: string): "pdftotext" | "ffmpeg" | null => {
  const ending = endingOf(path);
  return ending === "pdf" ? "pdftotext" : PICTURES[ending] === undefined ? null : "ffmpeg";
};

/** What it printed, or null when it is not there, fails, takes long or says too much. */
function printed(
  program: string,
  options: ReadonlyArray<string>,
  input: Uint8Array,
): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const child = NodeChildProcess.spawn(program, options, { stdio: ["pipe", "pipe", "ignore"] });
    const parts: Array<Buffer> = [];
    let size = 0;
    const end = (answer: Buffer | null) => {
      clearTimeout(limit);
      child.kill("SIGKILL");
      resolve(answer);
    };
    const limit = setTimeout(() => end(null), PATIENCE_MS);
    child.once("error", () => end(null));
    child.once("close", (code) => end(code === 0 && size > 0 ? Buffer.concat(parts) : null));
    child.stdout.on("data", (part: Buffer) => {
      size += part.length;
      if (size > MOST_OUTPUT) end(null);
      else parts.push(part);
    });
    // It may have seen enough before it read all of it.
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

/** The words of a PDF as Markdown, page after page. */
export async function wordsOfPdf(bytes: Uint8Array): Promise<string | null> {
  const text = (await printed("pdftotext", ["-enc", "UTF-8", "-", "-"], bytes))?.toString("utf8");
  const pages = (text ?? "")
    .split("\f")
    .map((page) => plain(page.trim()).replace(/^(\s*)([#>+-])/gmu, "$1\\$2"))
    .filter((page) => page !== "");
  return pages.length === 0 ? null : pages.join("\n\n---\n\n");
}

export async function asPng(path: string, bytes: Uint8Array): Promise<Uint8Array | null> {
  const format = PICTURES[endingOf(path)];
  if (format === undefined) return null;
  return printed(
    "ffmpeg",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "pipe",
      "-f",
      format,
      "-i",
      "pipe:0",
      "-frames:v",
      "1",
      "-vf",
      `scale='min(${WIDEST},iw)':-2`,
      "-c:v",
      "png",
      "-f",
      "image2pipe",
      "pipe:1",
    ],
    bytes,
  );
}
