/**
 * The box: the draft of the thread with its pieces, and the same line while it edits a queued message, an earlier one
 * or searches. The draft waits aside then and comes back.
 */
import type { TerminalEvent } from "../../term/types.ts";
import type { Attachment, Draft } from "../../client/types.ts";
import { createLine, type LineState, updateLine } from "../../ui/blocks/line.ts";
import { cleared, withSent } from "../../ui/editor/browse.ts";
import { type Document, fromText, isEmpty, join, ofPiece } from "../../ui/editor/document.ts";
import { insert } from "../../ui/editor/paste.ts";
import { edit } from "../../ui/editor/state.ts";
import type { Upload } from "../../client/areas/attachments/types.ts";
import { pastedImage } from "./attach.ts";
import {
  attachmentOf,
  createDraftFiles,
  failedIn,
  filesInText,
  pasteInto,
  pieceFor,
  withoutFiles,
  withUploads,
} from "./file-pieces.ts";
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

export function createBox(
  draft: Draft,
  host: {
    readonly changed: () => void;
    readonly fail: (reason: string) => void;
    /** How large pictures may be. */
    readonly size: () => { readonly largest?: number };
    /** Files belong to the answer that is being written, not to the next message. */
    readonly beforeFiles: () => void;
    /** A paste that stands in the box as text. */
    readonly pasted: (text: string) => void;
    /** The text of the draft changed by a key, not by sending. */
    readonly typed: (text: string) => void;
  },
): Box {
  let rich: Rich | null = null;
  let mode: Mode | null = null;
  let aside: LineState | null = null;
  let line = createLine({ multiline: true });
  /** Files the line of a mode has shown once. Deleting one there is meant. */
  const offered = new Set<string>();
  let stopMode = () => {};
  let began: Document | null = null;
  let quiet = false;
  let sentTexts: ReadonlyArray<string> = [];
  /** The draft belongs to whoever opened the thread since. */
  let closed = false;

  const plainOf = (text: string): Document => rich?.fromMessage(text) ?? fromText(text);
  const documentOf = (text: string): Document =>
    withContexts(text, (part) =>
      withComments(part, (words) => withSecrets(words, (each) => withReferences(each, plainOf))),
    );
  const stateOf = (id: string): Upload | undefined =>
    mode?.files?.draft.uploads.get()[id] ?? draft.uploads.get()[id];
  const files = createDraftFiles({
    line: () => line,
    setLine: (next) => {
      line = next;
    },
    draft: () => draft,
  });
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
        line = insert(line, join(fromText(gap), ofPiece(pieceFor(line, file, stateOf(file.id)))));
      }
    } else files.show();
  };
  const takesFiles = (): Draft | null => (mode === null ? draft : (mode.files?.draft ?? null));
  /** Says at each file how far it is. Neither undo nor the cursor notices. */
  const showUploads = () => {
    const before = line;
    line = withUploads(line, stateOf);
    if (began === before.document) began = line.document;
    host.changed();
  };
  const store = (text: string) => {
    quiet = true;
    draft.set(text);
    quiet = false;
  };
  const change = (next: LineState) => {
    if (closed) return;
    const before = line.document;
    line = next;
    if (next.document === before) return;
    files.touched();
    if (mode === null) {
      files.changed();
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
  const stops = [
    draft.subscribe(() => {
      if (quiet) return;
      const own = aside ?? line;
      if (draft.get() !== textOf(own.document)) {
        const next = createLine({ multiline: true });
        const filled = insert(next, documentOf(draft.get()));
        if (aside === null) {
          line = filled;
          files.textRead();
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
    files.textRead();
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
      files.dropRemoved();
      line = withoutFiles(line, own);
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
      files.dropRemoved();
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
        line = withoutFiles(line, filesInText(sent.line));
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
      const standing = line.document.pieces.filter((piece) => attachmentOf(piece) !== null);
      line = insert(
        createLine({ multiline: true }),
        join(...standing.map((piece) => join(ofPiece(piece), fromText(" "))), documentOf(text)),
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
      return [...filesInText(line)].flatMap((id) => all.find((file) => file.id === id) ?? []);
    },
    put: (document) => change(insert(line, document)),
    paste: (text) => {
      if (pastedImage(text) !== null) host.beforeFiles();
      pasteInto(text, takesFiles(), host.size(), () => {
        change(updateLine(line, { type: "paste", text } as TerminalEvent).state);
        host.pasted(text);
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
      const result = await to.attach({ ...source, ...host.size() });
      if (!result.ok) host.fail(result.message);
      return result.ok;
    },
    offerSent: (texts) => {
      if (texts.length === sentTexts.length && texts.every((text, at) => text === sentTexts[at]))
        return;
      sentTexts = texts;
      if (mode === null) line = withSent(line, texts.map(documentOf));
    },
    failedUploads: () => failedIn(line, takesFiles()),
    rich: () => rich,
    isClosed: () => closed,
    close: () => {
      closed = true;
      stopMode();
      files.dropRemoved();
      for (const stop of stops) stop();
    },
  };
}
