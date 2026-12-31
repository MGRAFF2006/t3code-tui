/** Files of a draft as pieces of its text, for the box of a thread and of a new one. */
import type { Upload } from "../../client/areas/attachments/types.ts";
import type { Attachment, AttachmentSource, Draft } from "../../client/types.ts";
import type { LineState } from "../../ui/blocks/line.ts";
import { PIECE } from "../../ui/editor/cells.ts";
import {
  type Document,
  EMPTY,
  fromText,
  join,
  ofPiece,
  type Piece,
  plainText,
  slice,
} from "../../ui/editor/document.ts";
import { insert } from "../../ui/editor/paste.ts";
import { changePiece, edit } from "../../ui/editor/state.ts";
import type { App } from "../types.ts";
import { pastedImage } from "./attach.ts";

/** The place of a file that only undo can bring back, see `Attachment.at`. */
const TAKEN_OUT = -1;
const PIECES = new RegExp(PIECE, "gu");
/** The longest side of a picture in pixels, as in T3's other clients, so that every agent takes it. */
const LARGEST_IMAGE = 2_000;

export const attachmentOf = ({ data }: Piece): string | null =>
  typeof data === "object" && data !== null && "attachment" in data
    ? String(data.attachment)
    : null;
/** The files that stand in the text, in their order. */
export const filesInText = (state: LineState): ReadonlySet<string> =>
  new Set(state.document.pieces.map(attachmentOf).filter((id) => id !== null));

const labelled = (name: string, upload: Upload | undefined) => {
  if (upload?.state === "uploading") return `[${name}, ${upload.percent} %]`;
  return upload?.state === "failed" ? `[${name}, not uploaded]` : `[${name}]`;
};

export function pieceFor(line: LineState, file: Attachment, upload: Upload | undefined): Piece {
  const image = file.type === "image";
  const kind = image ? "image" : "attachment";
  const number = 1 + line.document.pieces.filter((piece) => piece.kind === kind).length;
  const name = `${image ? "Image" : "File"} ${number}: ${file.name}`;
  return {
    id: `attachment:${file.id}`,
    kind,
    label: labelled(name, upload),
    text: "",
    data: { attachment: file.id, name },
  };
}

/** Says at each file how far it is. Neither undo nor the cursor notices. */
export function withUploads(
  line: LineState,
  stateOf: (id: string) => Upload | undefined,
): LineState {
  let next = line;
  for (const { id, data } of line.document.pieces) {
    const own = data as { readonly attachment?: string; readonly name?: string } | undefined;
    if (own?.attachment === undefined || own.name === undefined) continue;
    const label = labelled(own.name, stateOf(own.attachment));
    next = changePiece(next, id, (piece) => (piece.label === label ? piece : { ...piece, label }));
  }
  return next;
}

export function withoutFiles(from: LineState, ids: ReadonlySet<string>): LineState {
  let line = from;
  const { caret, document: before } = from;
  for (const piece of line.document.pieces) {
    if (!ids.has(attachmentOf(piece) ?? "")) continue;
    const index = line.document.pieces.indexOf(piece);
    const start = [...line.document.text.matchAll(PIECES)][index]!.index;
    line = edit(line, { start, end: start + 1 }, EMPTY);
  }
  const gone = (at: number) =>
    at -
    [...before.text.slice(0, at).matchAll(PIECES)].filter((_, index) =>
      ids.has(attachmentOf(before.pieces[index]!) ?? ""),
    ).length;
  return { ...line, caret: { ...caret, at: gone(caret.at), anchor: gone(caret.anchor) } };
}

/** How many letters of the text as it is kept stand before each file. */
export const placesIn = ({ document }: LineState): ReadonlyMap<string, number> =>
  new Map(
    [...document.text.matchAll(PIECES)].flatMap(({ index }, nth) => {
      const id = attachmentOf(document.pieces[nth]!);
      return id === null ? [] : [[id, plainText(slice(document, 0, index)).length] as const];
    }),
  );
/** The place in the line behind so many letters of its text, after what stands there already. */
function placeAt({ document }: LineState, letters: number): number {
  let [from, to] = [0, document.text.length];
  while (from < to) {
    const at = Math.ceil((from + to) / 2);
    if (plainText(slice(document, 0, at)).length <= letters) from = at;
    else to = at - 1;
  }
  return from;
}

/** Files that did not get to the machine, to try again. */
export function failedIn(
  line: LineState,
  draft: Draft | null,
): { readonly why: string; readonly retry: () => void } | null {
  if (draft === null) return null;
  const states = draft.uploads.get();
  const failed = [...filesInText(line)].flatMap((id) => {
    const state = states[id];
    return state?.state === "failed" ? [{ id, why: state.message }] : [];
  });
  if (failed.length === 0) return null;
  return {
    why: failed[0]!.why,
    retry: () => {
      for (const { id } of failed) draft.retryUpload(id);
    },
  };
}

export const smallerIn = (app: App) =>
  app.settings().shrinkImages ? { largest: LARGEST_IMAGE } : {};

/** The path of a picture becomes the picture. Everything else, and a picture that is none, stays text. */
export function pasteInto(
  text: string,
  to: Draft | null,
  size: { readonly largest?: number },
  plain: () => void,
): void {
  const path = to === null ? null : pastedImage(text);
  if (to === null || path === null) return plain();
  const source: AttachmentSource = { path, ...size };
  void to.attach(source).then((result) => {
    // Not a file after all, so it was meant as text.
    if (!result.ok) plain();
  });
}

export interface DraftFiles {
  /** The text was just read and nobody has touched it. Its files go where they stood, or before it when nobody knows. */
  readonly textRead: () => void;
  /** Files of the draft that the text does not show yet get their piece where the cursor is. */
  readonly show: () => void;
  /** The text changed. What is not in it any more goes with the message no longer, but undo may bring it back. */
  readonly changed: () => void;
  readonly dropRemoved: () => void;
  /** Something was typed somewhere. What comes next goes where the cursor is. */
  readonly touched: () => void;
}

/** Keeps the text of a draft and its files in step. */
export function createDraftFiles(host: {
  readonly line: () => LineState;
  readonly setLine: (line: LineState) => void;
  readonly draft: () => Draft | null;
}): DraftFiles {
  /** Taken out of the text but not yet deleted, because undo may bring them back. */
  const removed = new Set<string>();
  let fresh: number | null = null;
  const piece = (file: Attachment): Document =>
    ofPiece(pieceFor(host.line(), file, host.draft()?.uploads.get()[file.id]));
  /** The cursor stays at the end of the text. */
  const atStart = (file: Attachment) => {
    const line = host.line();
    const start = fresh ?? 0;
    const gap = line.document.text.slice(start).startsWith(" ") ? "" : " ";
    const next = edit(line, { start, end: start }, join(piece(file), fromText(gap)));
    fresh = start + 1 + gap.length;
    const at = next.document.text.length;
    host.setLine({ ...next, caret: { at, anchor: at, rowEnd: false }, undo: null });
  };
  const atPlace = (file: Attachment, letters: number) => {
    const line = host.line();
    const { text } = line.document;
    const start = placeAt(line, letters);
    const { length } = plainText(line.document);
    // Sending has cut off the space in front of it, and the one behind it is only kept once something was typed.
    const before = length > 0 && letters > length && !/\s$/u.test(text) ? " " : "";
    const after = start === text.length ? " " : "";
    const document = join(fromText(before), piece(file), fromText(after));
    const next = edit(line, { start, end: start }, document);
    const at = next.document.text.length;
    host.setLine({ ...next, caret: { at, anchor: at, rowEnd: false }, undo: null });
  };
  const keepPlaces = () => {
    const draft = host.draft();
    if (draft === null || draft.attachments.get().length === 0) return;
    draft.stand(
      new Map([...[...removed].map((id) => [id, TAKEN_OUT] as const), ...placesIn(host.line())]),
    );
  };
  return {
    textRead: () => {
      fresh = 0;
    },
    show: () => {
      // Files can come back before their text, and then nothing here says where they stood.
      const isBefore = fresh !== null || host.line().document.text === "";
      let isPlaced = false;
      for (const file of host.draft()?.attachments.get() ?? []) {
        if (removed.has(file.id) || filesInText(host.line()).has(file.id)) continue;
        // Nobody can undo any more what an earlier window did.
        if (fresh !== null && file.at === TAKEN_OUT) {
          host.draft()?.detach(file.id);
          continue;
        }
        if (isBefore && file.at !== undefined) {
          atPlace(file, file.at);
          isPlaced = true;
        } else if (fresh !== null) atStart(file);
        else host.setLine(insert(host.line(), join(piece(file), fromText(" "))));
      }
      if (fresh === null && !isPlaced) keepPlaces();
    },
    touched: () => {
      fresh = null;
    },
    changed: () => {
      fresh = null;
      const now = filesInText(host.line());
      for (const { id } of host.draft()?.attachments.get() ?? [])
        if (now.has(id)) removed.delete(id);
        else removed.add(id);
      keepPlaces();
    },
    dropRemoved: () => {
      for (const id of removed) host.draft()?.detach(id);
      removed.clear();
    },
  };
}
