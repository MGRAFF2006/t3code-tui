/**
 * The box: the draft of the thread with its pieces, and the same line while it edits a queued message, an earlier one
 * or searches. The draft waits aside then and comes back.
 */
import type { TerminalEvent } from "../../term/types.ts";
import type { Attachment, Draft } from "../../client/types.ts";
import { createLine, type LineState, updateLine } from "../../ui/blocks/line.ts";
import { cleared, withSent } from "../../ui/editor/browse.ts";
import {
  type Document,
  EMPTY,
  fromText,
  isEmpty,
  join,
  ofPiece,
  type Piece,
} from "../../ui/editor/document.ts";
import { PIECE } from "../../ui/editor/cells.ts";
import { insert } from "../../ui/editor/paste.ts";
import { changePiece, edit } from "../../ui/editor/state.ts";
import type { Upload } from "../../client/areas/attachments/types.ts";
import { pastedImage } from "./attach.ts";
import { withComments } from "./comments.ts";
import { textOf, withContexts } from "./contexts.ts";
import { withReferences, withSecrets } from "./references.ts";

/** Reads links to files and skills back into pieces. It loads T3's packages, so it comes after the first screen. */
type Rich = typeof import("../../ui/editor/convert.ts");

export interface Mode {
  readonly kind: "queued" | "from" | "find" | "answer";
  /** What the line is about: the queued or the earlier message. */
  readonly key: string;
  readonly text?: string;
  /** Where the keys go afterwards. */
  readonly back?: "read" | "write";
  /** Files it already has, and the box that takes new ones without touching the draft. */
  readonly files?: { readonly own: ReadonlyArray<Attachment>; readonly draft: Draft };
}

const PIECES = new RegExp(PIECE, "gu");

/** What was in the box when it was sent, to put it back if that fails. */
export interface Sent {
  readonly line: LineState;
  readonly text: string;
}

export interface Box {
  readonly line: () => LineState;
  /** The text as it is sent, long pastes and links in full. */
  readonly text: () => string;
  readonly isEmpty: () => boolean;
  /** Nothing was typed since a mode began. */
  readonly isUnchanged: () => boolean;
  readonly mode: () => Mode | null;
  readonly enter: (mode: Mode, line?: LineState) => void;
  /** `keep`: new files of the mode are still needed. */
  readonly leave: (keep?: "keep") => void;
  /**
   * The line of a mode goes on as the draft, with the cursor where it is and without the files in `own`. `swap` puts
   * its files and the draft that waited aside into each other's place.
   */
  readonly adopt: (swap: () => void, own: ReadonlySet<string>) => void;
  /** The files that stand in the line, in their order. */
  readonly files: () => ReadonlyArray<Attachment>;
  /** Puts something in where the cursor is. */
  readonly put: (document: Document) => void;
  readonly change: (next: LineState) => void;
  /** Empties the box and leaves the text in the draft, where the client takes it from. */
  readonly take: () => Sent;
  /** Before what was typed since. */
  readonly putBack: (sent: Sent) => void;
  /** The same for words that do not stand in the box. */
  readonly made: (text: string) => Sent;
  /** Other words for the same files. */
  readonly replace: (text: string) => void;
  /** Forgets the text for good. */
  readonly clear: () => void;
  readonly paste: (text: string) => void;
  /** What stands in the box now can go with files. */
  readonly takesFiles: () => boolean;
  readonly attach: (source: Parameters<Draft["attach"]>[0]) => Promise<boolean>;
  /** The messages Up brings back, oldest first. */
  readonly offerSent: (texts: ReadonlyArray<string>) => void;
  /** Files that did not get to the machine, to try again. */
  readonly failedUploads: () => { readonly why: string; readonly retry: () => void } | null;
  readonly rich: () => Rich | null;
  readonly isClosed: () => boolean;
  readonly close: () => void;
}

const attachmentOf = ({ data }: Piece): string | null =>
  typeof data === "object" && data !== null && "attachment" in data
    ? String(data.attachment)
    : null;

const labelled = (name: string, upload: Upload | undefined) => {
  if (upload?.state === "uploading") return `[${name}, ${upload.percent} %]`;
  return upload?.state === "failed" ? `[${name}, not uploaded]` : `[${name}]`;
};

export function createBox(
  draft: Draft,
  host: {
    readonly changed: () => void;
    readonly fail: (reason: string) => void;
    /** The longest side of a picture in pixels. null: they stay as they are. */
    readonly largest: () => number | null;
    /** Files belong to the answer that is being written, not to the next message. */
    readonly beforeFiles: () => void;
    /** A paste that stands in the box as text. */
    readonly pasted: (text: string) => void;
    /** The text of the draft changed by a key, not by sending. */
    readonly typed: (text: string) => void;
  },
): Box {
  const smaller = () => {
    const largest = host.largest();
    return largest === null ? {} : { largest };
  };
  let rich: Rich | null = null;
  let mode: Mode | null = null;
  let aside: LineState | null = null;
  let line = createLine({ multiline: true });
  /** Taken out of the text but not yet deleted, because undo may bring them back. */
  const removed = new Set<string>();
  /** Files the line of a mode has shown once. Deleting one there is meant. */
  const offered = new Set<string>();
  let stopMode = () => {};
  let began: Document | null = null;
  let quiet = false;
  /** The text was just read and nobody has touched it. Then this is where its next file goes. */
  let freshFiles: number | null = null;
  let sentTexts: ReadonlyArray<string> = [];
  /** The draft belongs to whoever opened the thread since. */
  let closed = false;

  const plainOf = (text: string): Document => rich?.fromMessage(text) ?? fromText(text);
  const documentOf = (text: string): Document =>
    withContexts(text, (part) =>
      withComments(part, (words) => withSecrets(words, (each) => withReferences(each, plainOf))),
    );
  const inText = (state: LineState) =>
    new Set(state.document.pieces.map(attachmentOf).filter((id) => id !== null));

  const stateOf = (id: string): Upload | undefined =>
    mode?.files?.draft.uploads.get()[id] ?? draft.uploads.get()[id];
  const pieceFor = (file: Attachment): Piece => {
    const image = file.type === "image";
    const number =
      1 +
      line.document.pieces.filter(({ kind }) => kind === (image ? "image" : "attachment")).length;
    const name = `${image ? "Image" : "File"} ${number}: ${file.name}`;
    return {
      id: `attachment:${file.id}`,
      kind: image ? "image" : "attachment",
      label: labelled(name, stateOf(file.id)),
      text: "",
      data: { attachment: file.id, name },
    };
  };
  /** A text that came back does not say where its files stood. They go before it, and the cursor stays at its end. */
  const atStart = (piece: Piece) => {
    const { text } = line.document;
    const start = freshFiles ?? 0;
    const gap = text.slice(start).startsWith(" ") ? "" : " ";
    line = edit(line, { start, end: start }, join(ofPiece(piece), fromText(gap)));
    freshFiles = start + 1 + gap.length;
    const at = line.document.text.length;
    line = { ...line, caret: { at, anchor: at, rowEnd: false }, undo: null };
  };
  /** Files of the draft that the text does not show yet get their piece where the cursor is. */
  const showFiles = () => {
    if (mode !== null) {
      for (const file of [
        ...(mode.files?.own ?? []),
        ...(mode.files?.draft.attachments.get() ?? []),
      ]) {
        if (offered.has(file.id)) continue;
        offered.add(file.id);
        const before = line.document.text.slice(0, line.caret.at);
        const gap = before === "" || /\s$/u.test(before) ? "" : " ";
        line = insert(line, join(fromText(gap), ofPiece(pieceFor(file))));
      }
      return;
    }
    for (const file of draft.attachments.get()) {
      if (removed.has(file.id) || inText(line).has(file.id)) continue;
      if (freshFiles !== null) atStart(pieceFor(file));
      else line = insert(line, join(ofPiece(pieceFor(file)), fromText(" ")));
    }
  };
  const takesFiles = (): Draft | null => (mode === null ? draft : (mode.files?.draft ?? null));
  /** Says at each file how far it is. Neither undo nor the cursor notices. */
  const showUploads = () => {
    for (const { id, data } of line.document.pieces) {
      const own = data as { readonly attachment?: string; readonly name?: string } | undefined;
      if (own?.attachment === undefined || own.name === undefined) continue;
      const label = labelled(own.name, stateOf(own.attachment));
      const before = line;
      line = changePiece(line, id, (piece) =>
        piece.label === label ? piece : { ...piece, label },
      );
      if (began === before.document) began = line.document;
    }
    host.changed();
  };
  const store = (text: string) => {
    quiet = true;
    draft.set(text);
    quiet = false;
  };
  const dropRemoved = () => {
    for (const id of removed) draft.detach(id);
    removed.clear();
  };

  const change = (next: LineState) => {
    if (closed) return;
    const before = line.document;
    line = next;
    if (next.document === before) return;
    freshFiles = null;
    if (mode === null) {
      const now = inText(next);
      for (const file of draft.attachments.get())
        if (now.has(file.id)) removed.delete(file.id);
        else removed.add(file.id);
      const text = textOf(next.document);
      store(text);
      host.typed(text);
    } else if ((mode.kind === "queued" || mode.kind === "answer") && began !== null) {
      // On disk with every key, because the program can end at any time.
      const text = textOf(next.document);
      mode.files?.draft.set(mode.kind === "queued" && text === textOf(began) ? "" : text);
    }
    host.changed();
  };
  const withoutFiles = (ids: ReadonlySet<string>) => {
    const { caret, document: before } = line;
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
    line = { ...line, caret: { ...caret, at: gone(caret.at), anchor: gone(caret.anchor) } };
  };

  const stops = [
    draft.subscribe(() => {
      if (quiet) return;
      const own = aside ?? line;
      if (draft.get() !== textOf(own.document)) {
        const next = createLine({ multiline: true });
        const filled = insert(next, documentOf(draft.get()));
        if (aside === null) {
          line = filled;
          freshFiles = 0;
        } else aside = filled;
      }
      host.changed();
    }),
    draft.uploads.subscribe(showUploads),
    draft.attachments.subscribe(() => {
      showFiles();
      host.changed();
    }),
  ];
  if (draft.get() !== "") {
    freshFiles = 0;
    line = { ...insert(line, documentOf(draft.get())), undo: null };
  }
  showFiles();
  void import("../../ui/editor/convert.ts").then((loaded) => {
    rich = loaded;
    // Links in a kept draft become readable, unless somebody already works on it.
    if (mode === null && line.undo === null && line.document.pieces.length === 0) {
      const document = documentOf(textOf(line.document));
      if (document.pieces.length > 0) {
        line = { ...insert(createLine({ multiline: true }), document), undo: null };
        host.changed();
      }
    }
  });

  return {
    line: () => line,
    text: () => textOf(line.document),
    isEmpty: () => isEmpty(line.document),
    isUnchanged: () => line.document === began,
    mode: () => mode,
    enter: (next, start) => {
      aside ??= line;
      mode = next;
      line =
        start ??
        insert(createLine({ multiline: next.kind !== "find" }), documentOf(next.text ?? ""));
      stopMode();
      offered.clear();
      const stopsOfMode = next.files && [
        next.files.draft.attachments.subscribe(() => {
          showFiles();
          host.changed();
        }),
        next.files.draft.uploads.subscribe(showUploads),
      ];
      stopMode = () => stopsOfMode?.forEach((stop) => stop());
      showFiles();
      began = line.document;
      host.changed();
    },
    leave: (keep) => {
      stopMode();
      stopMode = () => {};
      if (keep === undefined && mode?.files)
        for (const { id } of mode.files.draft.attachments.get()) mode.files.draft.detach(id);
      if (keep === undefined && (mode?.kind === "queued" || mode?.kind === "answer"))
        mode.files?.draft.set("");
      if (aside !== null) line = aside;
      aside = null;
      mode = null;
      showFiles();
      host.changed();
    },
    adopt: (swap, own) => {
      dropRemoved();
      withoutFiles(own);
      stopMode();
      stopMode = () => {};
      aside = null;
      mode = null;
      began = null;
      quiet = true;
      swap();
      quiet = false;
      store(textOf(line.document));
      showFiles();
      host.changed();
    },
    change,
    take: () => {
      dropRemoved();
      const sent = { line, text: textOf(line.document).trimEnd().replace(/^ +/u, "") };
      line = cleared(line);
      store(sent.text);
      return sent;
    },
    putBack: (sent) => {
      if (isEmpty(sent.line.document)) return;
      if (closed) {
        mode = null;
        line = insert(createLine({ multiline: true }), documentOf(draft.get()));
      }
      // While an earlier message is edited, the draft waits aside.
      const edited = mode === null ? null : line;
      if (edited !== null) line = aside ?? createLine({ multiline: true });
      if (isEmpty(line.document)) line = sent.line;
      else {
        withoutFiles(inText(sent.line));
        const before = join(sent.line.document, fromText("\n\n"));
        const at = line.caret.at + before.text.length;
        line = edit(line, { start: 0, end: 0 }, before);
        line = { ...line, caret: { ...line.caret, at, anchor: at } };
      }
      store(textOf(line.document));
      if (edited !== null) {
        aside = line;
        line = edited;
      }
      host.changed();
    },
    made: (text) => ({
      line: insert(createLine({ multiline: true }), documentOf(text)),
      text: text.trim(),
    }),
    replace: (text) => {
      const files = line.document.pieces.filter((piece) => attachmentOf(piece) !== null);
      line = insert(
        createLine({ multiline: true }),
        join(...files.map((piece) => join(ofPiece(piece), fromText(" "))), documentOf(text)),
      );
    },
    clear: () => {
      line = cleared(line);
      store("");
      host.changed();
    },
    files: () => {
      const all = [
        ...(mode === null ? draft.attachments.get() : (mode.files?.own ?? [])),
        ...(mode?.files?.draft.attachments.get() ?? []),
      ];
      return [...inText(line)].flatMap((id) => all.find((file) => file.id === id) ?? []);
    },
    put: (document) => change(insert(line, document)),
    paste: (text) => {
      if (pastedImage(text) !== null) host.beforeFiles();
      const path = takesFiles() ? pastedImage(text) : null;
      const plain = () => {
        change(updateLine(line, { type: "paste", text } as TerminalEvent).state);
        host.pasted(text);
      };
      if (path === null) plain();
      else
        void takesFiles()!
          .attach({ path, ...smaller() })
          .then((result) => {
            // Not a file after all, so it was meant as text.
            if (!result.ok) plain();
          });
    },
    takesFiles: () => takesFiles() !== null,
    attach: async (source) => {
      host.beforeFiles();
      const to = takesFiles();
      if (to === null) {
        host.fail("Files can be added once this is sent or left with Esc.");
        return false;
      }
      const result = await to.attach({ ...source, ...smaller() });
      if (!result.ok) host.fail(result.message);
      return result.ok;
    },
    offerSent: (texts) => {
      if (texts.length === sentTexts.length && texts.every((text, at) => text === sentTexts[at]))
        return;
      sentTexts = texts;
      if (mode === null) line = withSent(line, texts.map(documentOf));
    },
    failedUploads: () => {
      const from = takesFiles();
      if (from === null) return null;
      const states = from.uploads.get();
      const failed = [...inText(line)].flatMap((id) => {
        const state = states[id];
        return state?.state === "failed" ? [{ id, why: state.message }] : [];
      });
      if (failed.length === 0) return null;
      return {
        why: failed[0]!.why,
        retry: () => {
          for (const { id } of failed) from.retryUpload(id);
        },
      };
    },
    rich: () => rich,
    isClosed: () => closed,
    close: () => {
      closed = true;
      stopMode();
      dropRemoved();
      for (const stop of stops) stop();
    },
  };
}
