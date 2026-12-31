/** Files for the message that starts a thread. They lie in the draft of the project, on this computer, and its machine gets them. */
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Attachment, Draft, Project } from "../../client/types.ts";
import { type LineState, lineText } from "../../ui/blocks/line.ts";
import { type Document, EMPTY, fromText, join, ofPiece } from "../../ui/editor/document.ts";
import { inked } from "../../ui/blocks/text.ts";
import {
  createDraftFiles,
  type DraftFiles,
  failedIn,
  filesInText,
  pasteInto,
  pieceFor,
  smallerIn,
  withUploads,
} from "../conversation/file-pieces.ts";
import { createFileWatch, fileWords } from "../conversation/pasted-files.ts";
import type { FileDesk } from "../conversation/types.ts";
import type { App, Status } from "../types.ts";

const STARTING = "The last one is still starting. Attach it once that is done.";
const NO_PROJECT = "Choose a project first, with ^O. Its machine gets the file.";

export interface NewFiles extends Pick<DraftFiles, "textRead" | "show" | "changed"> {
  readonly desk: FileDesk;
  /** The box of another project is shown. `moves`: the files in the text go along with it. */
  readonly use: (next: Draft, moves: boolean) => void;
  /** What waited there and is not in the text yet, to be put in together with its own text. */
  readonly waiting: () => Document;
  /** How many go with the message. */
  readonly count: () => number;
  readonly paste: (text: string) => void;
  readonly status: (width: number) => Status;
  readonly failed: () => ReturnType<typeof failedIn>;
  /** Before a start: only what stands in the text goes with it. What was parted from it waits until `takeBack`. */
  readonly settle: () => void;
  readonly takeBack: () => void;
  readonly close: () => void;
}

/** Where files wait for the length of a start. It is a draft too, so that a crash does not lose them. */
const asideOf = (app: App, { environmentId, id }: Project): Draft =>
  app.client.newDraft(environmentId, `${id}:aside` as ProjectId);
const idsOf = (files: ReadonlyArray<Attachment>): ReadonlySet<string> =>
  new Set(files.map(({ id }) => id));

export function createNewFiles(
  app: App,
  page: {
    readonly project: () => Project | null;
    readonly line: () => LineState;
    readonly setLine: (line: LineState) => void;
    /** As if somebody had typed it. */
    readonly change: (line: LineState) => void;
    readonly plain: (text: string) => void;
    /** The message is on its way, and what is in the draft belongs to it. */
    readonly isStarting: () => boolean;
    /** Files came or went. */
    readonly changed: () => void;
    readonly isClosed: () => boolean;
  },
): NewFiles {
  let draft: Draft | null = null;
  /** The project of this draft. */
  let at: Project | null = null;
  let stops: ReadonlyArray<() => void> = [];
  /** Those that stood here before the text came along. ^Z parts them from it again. */
  let waited: ReadonlySet<string> = new Set();
  const { line, setLine } = page;
  const files = createDraftFiles({ line, setLine, draft: () => draft });
  const takes = () => (page.isStarting() ? null : draft);

  const box: FileDesk["box"] = {
    line,
    text: () => lineText(line()),
    mode: () => null,
    isClosed: page.isClosed,
    change: page.change,
    takesFiles: () => takes() !== null,
    attach: async (source) => {
      const to = takes();
      if (to === null) {
        app.fail(draft === null ? NO_PROJECT : STARTING);
        return false;
      }
      const result = await to.attach({ ...source, ...smallerIn(app) });
      if (!result.ok) app.fail(result.message);
      return result.ok;
    },
    failedUploads: () => failedIn(line(), draft),
  };
  const host = () =>
    app
      .overview()
      .hosts.find(({ environmentId }) => environmentId === page.project()?.environmentId) ?? null;
  const pastedFiles = createFileWatch(box, {
    isElsewhere: () => host()?.local === false,
    changed: () => app.redraw(),
  });
  const desk: FileDesk = { app, host, box, pastedFiles, go: () => {} };
  const show = () => {
    if (!page.isStarting()) files.show();
  };
  const stop = () => {
    for (const each of stops) each();
    stops = [];
  };
  const giveBack = (to: Draft, from: Project) => {
    const aside = asideOf(app, from);
    to.takeFiles(aside, idsOf(aside.attachments.get()));
  };
  const settle = () => {
    if (draft === null || at === null) return;
    const there = filesInText(line());
    asideOf(app, at).takeFiles(draft, new Set([...waited].filter((id) => !there.has(id))));
    files.dropRemoved();
  };
  return {
    ...files,
    desk,
    show,
    use: (next, moves) => {
      stop();
      if (draft !== null && at !== null) {
        settle();
        if (moves) next.takeFiles(draft, filesInText(line()));
        giveBack(draft, at);
      }
      draft = next;
      at = page.project();
      waited = new Set();
      if (at !== null) giveBack(next, at);
      stops = [
        next.attachments.subscribe(() => {
          show();
          page.changed();
        }),
        next.uploads.subscribe(() => {
          setLine(withUploads(line(), (id) => next.uploads.get()[id]));
          app.redraw("data");
        }),
      ];
    },
    waiting: () => {
      const there = filesInText(line());
      const missing = (draft?.attachments.get() ?? []).filter(({ id }) => !there.has(id));
      waited = idsOf(missing);
      return missing.reduce<Document>(
        (all, file) =>
          join(all, ofPiece(pieceFor(line(), file, draft?.uploads.get()[file.id])), fromText(" ")),
        EMPTY,
      );
    },
    count: () => filesInText(line()).size,
    paste: (text) =>
      pasteInto(text, takes(), smallerIn(app), () => {
        page.plain(text);
        pastedFiles.pasted(text);
      }),
    failed: box.failedUploads,
    status: (width) => {
      const failed = box.failedUploads();
      if (failed !== null) return { left: [inked(failed.why, "woke")], right: [] };
      const words = fileWords(desk, width);
      return { left: words === null ? [] : [{ text: words }], right: [] };
    },
    settle,
    takeBack: () => {
      if (draft !== null && at !== null) giveBack(draft, at);
    },
    close: stop,
  };
}
