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
  fromText,
  isEmpty,
  join,
  ofPiece,
  plainText,
  type Piece,
} from "../../ui/editor/document.ts";
import { insert } from "../../ui/editor/paste.ts";
import { pastedImage } from "./attach.ts";
import { withComments } from "./comments.ts";

/** Reads links to files and skills back into pieces. It loads T3's packages, so it comes after the first screen. */
type Rich = typeof import("../../ui/editor/convert.ts");

export interface Mode {
  readonly kind: "queued" | "from" | "find";
  /** What the line is about: the queued or the earlier message. */
  readonly key: string;
  readonly text?: string;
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
  readonly mode: () => Mode | null;
  readonly enter: (mode: Mode, line?: LineState) => void;
  readonly leave: () => void;
  readonly change: (next: LineState) => void;
  /** Empties the box and leaves the text in the draft, where the client takes it from. */
  readonly take: () => Sent;
  readonly putBack: (sent: Sent) => void;
  /** Other words for the same files. */
  readonly replace: (text: string) => void;
  /** Forgets the text for good. */
  readonly clear: () => void;
  readonly paste: (text: string) => void;
  readonly attach: (source: Parameters<Draft["attach"]>[0]) => Promise<boolean>;
  /** The messages Up brings back, oldest first. */
  readonly offerSent: (texts: ReadonlyArray<string>) => void;
  readonly rich: () => Rich | null;
  readonly close: () => void;
}

const attachmentOf = ({ data }: Piece): string | null =>
  typeof data === "object" && data !== null && "attachment" in data
    ? String(data.attachment)
    : null;

export function createBox(
  draft: Draft,
  host: {
    readonly changed: () => void;
    readonly fail: (reason: string) => void;
    /** The text of the draft changed by a key, not by sending. */
    readonly typed: (text: string) => void;
  },
): Box {
  let rich: Rich | null = null;
  let mode: Mode | null = null;
  let aside: LineState | null = null;
  let line = createLine({ multiline: true });
  /** Taken out of the text but not yet deleted, because undo may bring them back. */
  const removed = new Set<string>();
  let quiet = false;
  let sentTexts: ReadonlyArray<string> = [];

  const plainOf = (text: string): Document => rich?.fromMessage(text) ?? fromText(text);
  const documentOf = (text: string): Document => withComments(text, plainOf);
  const inText = (state: LineState) =>
    new Set(state.document.pieces.map(attachmentOf).filter((id) => id !== null));

  const pieceFor = (file: Attachment): Piece => {
    const image = file.type === "image";
    const number =
      1 +
      line.document.pieces.filter(({ kind }) => kind === (image ? "image" : "attachment")).length;
    return {
      id: `attachment:${file.id}`,
      kind: image ? "image" : "attachment",
      label: `[${image ? "Image" : "File"} ${number}: ${file.name}]`,
      text: "",
      data: { attachment: file.id },
    };
  };
  /** Files of the draft that the text does not show yet get their piece where the cursor is. */
  const showFiles = () => {
    if (mode !== null) return;
    for (const file of draft.attachments.get()) {
      if (removed.has(file.id) || inText(line).has(file.id)) continue;
      line = insert(line, join(ofPiece(pieceFor(file)), fromText(" ")));
    }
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
    const before = line.document;
    line = next;
    if (next.document === before) return;
    if (mode === null) {
      const now = inText(next);
      for (const file of draft.attachments.get())
        if (now.has(file.id)) removed.delete(file.id);
        else removed.add(file.id);
      const text = plainText(next.document);
      store(text);
      host.typed(text);
    }
    host.changed();
  };

  const stops = [
    draft.subscribe(() => {
      if (quiet) return;
      const own = aside ?? line;
      if (draft.get() !== plainText(own.document)) {
        const next = createLine({ multiline: true });
        const filled = insert(next, documentOf(draft.get()));
        if (aside === null) line = filled;
        else aside = filled;
      }
      host.changed();
    }),
    draft.attachments.subscribe(() => {
      showFiles();
      host.changed();
    }),
  ];
  if (draft.get() !== "") line = { ...insert(line, documentOf(draft.get())), undo: null };
  showFiles();
  void import("../../ui/editor/convert.ts").then((loaded) => {
    rich = loaded;
    // Links in a kept draft become readable, unless somebody already works on it.
    if (mode === null && line.undo === null && line.document.pieces.length === 0) {
      const document = documentOf(plainText(line.document));
      if (document.pieces.length > 0) {
        line = { ...insert(createLine({ multiline: true }), document), undo: null };
        host.changed();
      }
    }
  });

  return {
    line: () => line,
    text: () => plainText(line.document),
    isEmpty: () => isEmpty(line.document),
    mode: () => mode,
    enter: (next, start) => {
      aside ??= line;
      mode = next;
      line =
        start ??
        insert(createLine({ multiline: next.kind !== "find" }), documentOf(next.text ?? ""));
      host.changed();
    },
    leave: () => {
      if (aside !== null) line = aside;
      aside = null;
      mode = null;
      showFiles();
      host.changed();
    },
    change,
    take: () => {
      dropRemoved();
      const sent = { line, text: plainText(line.document).trimEnd() };
      line = cleared(line);
      store(sent.text);
      return sent;
    },
    putBack: (sent) => {
      if (!isEmpty(line.document)) return;
      line = sent.line;
      store(plainText(line.document));
      host.changed();
    },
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
    paste: (text) => {
      const path = mode === null ? pastedImage(text) : null;
      const plain = () => change(updateLine(line, { type: "paste", text } as TerminalEvent).state);
      if (path === null) plain();
      else
        void draft.attach({ path }).then((result) => {
          // Not a file after all, so it was meant as text.
          if (!result.ok) plain();
        });
    },
    attach: async (source) => {
      const result = await draft.attach(source);
      if (!result.ok) host.fail(result.message);
      return result.ok;
    },
    offerSent: (texts) => {
      if (texts.length === sentTexts.length && texts.every((text, at) => text === sentTexts[at]))
        return;
      sentTexts = texts;
      if (mode === null) line = withSent(line, texts.map(documentOf));
    },
    rich: () => rich,
    close: () => {
      dropRemoved();
      for (const stop of stops) stop();
    },
  };
}
