/**
 * Paths that were pasted or dropped into the box of a thread on another machine. They stay as text, because the same path may
 * exist there too, and the rule offers the files of this computer in their place.
 */
// oxlint-disable effecttsgo/node-builtin-import -- the files of this machine, outside of any Effect runtime
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import { cleanText, fromText } from "../../ui/editor/document.ts";
import { PIECE } from "../../ui/editor/cells.ts";
import { edit, place } from "../../ui/editor/state.ts";
import type { LineState } from "../../ui/blocks/line.ts";
import { measure } from "../../ui/text/cells.ts";
import { mayNot } from "../rights.ts";
import type { App } from "../types.ts";
import type { Box } from "./box.ts";
import { whenBack } from "./came-late.ts";
import { type FileDesk, fileDeskOf } from "./types.ts";

const LONGEST = 20_000;
/** As many as T3 takes with one message. */
const MOST = 100;
/** An address, or a word of a shell: quoted parts, letters behind a backslash and everything else but spaces, in any order. */
const WORD = /file:\/\/\S+|(?:'[^']*'|"(?:\\.|[^"\\])*"|\\.|[^\s'"\\])+/gsu;
const PART = /'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)|([^'"\\]+)/gsu;

interface PathWord {
  /** As it stands in the text. */
  readonly as: string;
  readonly path: string;
}
export interface PastedFile extends PathWord {
  readonly kind: "file" | "folder" | "large";
}

const pathOf = (text: string): string | null => {
  if (text.startsWith("file://"))
    try {
      return NodeURL.fileURLToPath(text);
    } catch {
      return null;
    }
  if (text.startsWith("~/")) return NodePath.join(NodeOS.homedir(), text.slice(2));
  return NodePath.isAbsolute(text) ? text : null;
};
const unquoted = (word: string) =>
  word.replace(PART, (_, single?: string, double?: string, letter?: string, plain?: string) =>
    double === undefined
      ? (single ?? letter ?? plain ?? "")
      : double.replace(/\\(["\\$`])/gu, "$1"),
  );

/** What a line can mean: one path with spaces in it, or the words of a shell. */
function readings(line: string): ReadonlyArray<ReadonlyArray<PathWord>> {
  const whole = pathOf(line);
  const words = (line.match(WORD) ?? []).map((as) => ({
    as,
    path: pathOf(as.startsWith("file://") ? as : unquoted(as)),
  }));
  const isAll = words.length > 0 && words.every((word) => word.path !== null);
  return [
    ...(whole === null ? [] : [[{ as: line, path: whole }]]),
    ...(isAll ? [words as ReadonlyArray<PathWord>] : []),
  ];
}

async function look(word: PathWord, largest: () => Promise<number>): Promise<PastedFile | null> {
  const stat = await NodeFSP.stat(word.path).catch(() => null);
  if (stat?.isDirectory()) return { ...word, kind: "folder" };
  if (!stat?.isFile()) return null;
  return { ...word, kind: stat.size > (await largest()) ? "large" : "file" };
}

/** The files a text names, null when it says anything else or one of them is not here. */
export async function filesIn(text: string): Promise<ReadonlyArray<PastedFile> | null> {
  if (text.length > LONGEST) return null;
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (lines.length === 0 || lines.length > MOST) return null;
  // The rules load a part of T3, so only when there is a file.
  const largest = async () =>
    (await import("@t3tools/contracts/chatAttachment")).PROVIDER_SEND_TURN_MAX_FILE_BYTES;
  const found: Array<PastedFile> = [];
  for (const line of lines) {
    let here: ReadonlyArray<PastedFile | null> = [null];
    for (const words of readings(line)) {
      if (found.length + words.length > MOST) return null;
      here = await Promise.all(words.map((word) => look(word, largest)));
      if (!here.includes(null)) break;
    }
    if (here.includes(null)) return null;
    found.push(...(here as ReadonlyArray<PastedFile>));
  }
  return found;
}

/** Where the path stands, not as the beginning of a longer one or as the end of an address. */
const placeOf = (text: string, { as }: PathWord): number => {
  for (let at = text.indexOf(as); at >= 0; at = text.indexOf(as, at + 1))
    if (text[at - 1] !== "/" && !/^[\p{L}\p{N}_/-]/u.test(text.slice(at + as.length))) return at;
  return -1;
};

/**
 * The paths that stand in the text, in their order. One that was pasted before in another shape can be a part of another one,
 * as `/a b` is of `'/a b'`: then the longer one is what stands there.
 */
function standing(text: string, known: ReadonlyArray<PastedFile>): ReadonlyArray<PastedFile> {
  const found: Array<{ readonly at: number; readonly file: PastedFile }> = [];
  let rest = text;
  for (const file of known.toSorted((one, other) => other.as.length - one.as.length)) {
    const at = placeOf(rest, file);
    if (at < 0) continue;
    found.push({ at, file });
    // As long as before, so that every place stays the same.
    for (let next = at; next >= 0; next = placeOf(rest, file))
      rest = `${rest.slice(0, next)}${"\0".repeat(file.as.length)}${rest.slice(next + file.as.length)}`;
  }
  return found.toSorted((one, other) => one.at - other.at).map(({ file }) => file);
}

export interface FileWatch {
  readonly pasted: (text: string) => void;
  /** Those whose path still stands in the message. */
  readonly found: () => ReadonlyArray<PastedFile>;
}

export function createFileWatch(
  box: Pick<Box, "text" | "takesFiles" | "isClosed">,
  host: { readonly isElsewhere: () => boolean; readonly changed: () => void },
): FileWatch {
  let known: ReadonlyArray<PastedFile> = [];
  /** Pastes that are still looked at. Until then an older shape could be taken for a part of the new one. */
  let looking = 0;
  let last: { readonly text: string; readonly files: ReadonlyArray<PastedFile> } | null = null;
  return {
    pasted: (raw) => {
      if (!host.isElsewhere()) return;
      looking += 1;
      const found = filesIn(cleanText(raw)).catch(() => null);
      void found.then((files) => {
        looking -= 1;
        if (files === null && known.length > 0) host.changed();
        if (files === null || box.isClosed()) return;
        known = [...known.filter(({ as }) => files.every((file) => file.as !== as)), ...files];
        last = null;
        host.changed();
      });
    },
    found: () => {
      if (known.length === 0 || looking > 0 || !box.takesFiles()) return [];
      const text = box.text();
      if (last?.text !== text) last = { text, files: standing(text, known) };
      return last.files;
    },
  };
}

const attachable = (files: ReadonlyArray<PastedFile>) =>
  files.filter(({ kind }) => kind === "file");

/** What the rule says, with where the agent is if there is room for it. null: nothing. */
export function fileWords(desk: FileDesk, width: number): string | null {
  const all = desk.pastedFiles.found();
  if (all.length === 0) return null;
  const host = desk.host();
  if (mayNot(desk.app, host?.environmentId, "orchestration:operate") !== null) return null;
  const files = attachable(all);
  const large = all.find(({ kind }) => kind === "large");
  const largeWords = large && `${NodePath.basename(large.path)} is larger than 50 MB`;
  if (largeWords && files.length > 0) return `${largeWords}. ^K attaches the rest`;
  if (largeWords) return `${largeWords} and cannot be attached`;
  if (files.length > 0 && files.length < all.length)
    return `${files.length} of these ${all.length} ${files.length === 1 ? "is a file. ^K attaches it" : "are files. ^K attaches them"}`;
  const is = all.length === 1 ? "is" : "are";
  const noun = files.length > 0 ? "file" : "folder";
  const what = all.length === 1 ? `This ${noun}` : `These ${all.length} ${noun}s`;
  const how =
    files.length === 0
      ? "Only files can be attached"
      : `^K attaches ${all.length === 1 ? "it" : "them"}`;
  const full = `${what} ${is} here, the agent on ${host?.label}. ${how}`;
  return measure(full) <= width ? full : `${what} ${is} on this computer. ${how}`;
}

/** The line with the path in plain text and the cursor behind it, also out of a folded paste. null: it is gone. */
function atPath(line: LineState, file: PathWord): { line: LineState; start: number } | null {
  let next = line;
  let start = placeOf(next.document.text, file);
  if (start < 0) {
    const { text, pieces } = next.document;
    const index = pieces.findIndex(
      (piece) => piece.kind === "text" && placeOf(piece.text, file) >= 0,
    );
    if (index < 0) return null;
    const at = [...text.matchAll(new RegExp(PIECE, "gu"))][index]!.index;
    next = edit(next, { start: at, end: at + 1 }, fromText(pieces[index]!.text));
    start = placeOf(next.document.text, file);
  }
  return { line: place(next, start + file.as.length), start };
}

/** Each file takes the place of its path. A path stays when its file cannot be attached, and `attach` says why. */
export async function attachAll(desk: FileDesk): Promise<void> {
  const { box, app } = desk;
  const { isHere, isSameBox } = whenBack(desk);
  for (const file of attachable(desk.pastedFiles.found())) {
    const at = atPath(box.line(), file);
    if (at === null) continue;
    box.change(at.line);
    const isAttached = await box.attach({ path: file.path });
    if (!isSameBox()) return app.fail("Not every file is attached, because you went on.");
    if (!isAttached) continue;
    // Somebody can have typed meanwhile, so it is looked for again.
    const start = placeOf(box.line().document.text, file);
    if (start < 0) continue;
    box.change(edit(box.line(), { start, end: start + file.as.length }, fromText("")));
  }
  const line = box.line();
  box.change(place(line, line.document.text.length));
  if (isHere()) desk.go("write");
}

export const pastedIn = (app: App) => attachable(fileDeskOf(app)?.pastedFiles.found() ?? []);
