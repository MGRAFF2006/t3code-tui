/** Words as a person moves and deletes by them: a run of letters, a run of signs, or a piece. */
import { clusterAt, PIECE, snap } from "./cells.ts";

type Kind = "space" | "word" | "sign" | "piece";
const WORD = /^[\p{L}\p{N}\p{M}_]/u;
const APOSTROPHE = /^['’]$/;
/** Written without spaces, so a dictionary has to say where words end. */
const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]/;
const LOOKUP = 400;
let dictionary: Intl.Segmenter | undefined;

function kindAt(text: string, start: number, end: number): Kind {
  const cluster = text.slice(start, end);
  if (cluster === PIECE) return "piece";
  if (/^\s/.test(cluster)) return "space";
  if (WORD.test(cluster)) return "word";
  const inWord =
    APOSTROPHE.test(cluster) &&
    start > 0 &&
    WORD.test(text.slice(clusterAt(text, start - 1).start, start)) &&
    WORD.test(text.slice(end, end + 2));
  return inWord ? "word" : "sign";
}

/** The run of one kind around the grapheme at `at`. */
function runAt(text: string, at: number): { kind: Kind; start: number; end: number } {
  const first = clusterAt(text, at);
  let { start, end } = first;
  const kind = kindAt(text, start, end);
  if (kind === "piece" || text[start] === "\n") return { kind, start, end };
  while (start > 0) {
    const before = clusterAt(text, start - 1);
    if (text[before.start] === "\n" || kindAt(text, before.start, before.end) !== kind) break;
    start = before.start;
  }
  while (end < text.length) {
    const after = clusterAt(text, end);
    if (text[after.start] === "\n" || kindAt(text, after.start, after.end) !== kind) break;
    end = after.end;
  }
  if (kind !== "word") return { kind, start, end };
  const from = Math.max(start, snap(text, at - LOOKUP));
  const run = text.slice(from, Math.min(end, at + LOOKUP));
  if (!UNSPACED.test(run)) return { kind, start, end };
  dictionary ??= new Intl.Segmenter(undefined, { granularity: "word" });
  const word = dictionary.segment(run).containing(at - from);
  if (word === undefined) return { kind, start, end };
  return {
    kind,
    start: clusterAt(text, from + word.index).start,
    end: snap(text, from + word.index + word.segment.length),
  };
}

/** For a double click. Past the end it is the last word. */
export function wordAround(text: string, at: number): { start: number; end: number } {
  if (text === "") return { start: 0, end: 0 };
  const index = at >= text.length || (text[at] === "\n" && at > 0) ? at - 1 : at;
  if (text[index] === "\n") return { start: at, end: at };
  const { start, end } = runAt(text, index);
  return { start, end };
}

export function wordLeft(text: string, from: number): number {
  let at = from;
  while (at > 0) {
    const run = runAt(text, at - 1);
    at = run.start;
    if (run.kind !== "space") break;
  }
  return at;
}

export function wordRight(text: string, from: number): number {
  let at = from;
  while (at < text.length) {
    const run = runAt(text, at);
    at = run.end;
    if (run.kind !== "space") break;
  }
  return at;
}

/** Like moving, but a line break is deleted alone. */
export function deleteWordLeft(text: string, from: number): number {
  if (text[from - 1] === "\n") return from - 1;
  return Math.max(wordLeft(text, from), text.lastIndexOf("\n", from - 1) + 1);
}

export function deleteWordRight(text: string, from: number): number {
  if (text[from] === "\n") return from + 1;
  const line = text.indexOf("\n", from);
  return Math.min(wordRight(text, from), line === -1 ? text.length : line);
}
