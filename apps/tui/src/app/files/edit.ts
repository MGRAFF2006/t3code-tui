/** Editing a file: out to the editor, back, and what happens when somebody else changed it meanwhile. */
import type { WorkspaceFile } from "../../client/areas/files/types.ts";
import type { ThreadRef } from "../../client/types.ts";
import type { Line } from "../../ui/types.ts";
import { refused } from "../rights.ts";
import type { App } from "../types.ts";
import { editorName, editText } from "./editor.ts";
import { changed, merge } from "./merge.ts";
import type { FilePage } from "./page.ts";
import { splitLines } from "./text.ts";
import { undoOn } from "./undo.ts";
import { type Unsaved, unsavedTexts } from "./unsaved.ts";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Why a file cannot be edited here, or null. */
export function cannotEdit(file: WorkspaceFile): string | null {
  if (file.text === null) return "This is not a text file.";
  if (file.truncated) return "Only the start of this file is here, so it cannot be edited.";
  return file.readOnly ? "T3 only changes files inside of this folder." : null;
}

/** The only text of its kind is gone then. */
export const askToDrop = (app: App, name: string, run: () => void): void =>
  app.open({
    kind: "choose",
    title: `Drop your text for ${name}?`,
    text: "What you wrote and is not in the file is lost.",
    answers: [
      { key: "y", label: "Drop it", run },
      { key: "n", label: "Keep it", run: () => {} },
    ],
  });

export interface Editing {
  readonly edit: (file: WorkspaceFile, line: number) => Promise<void>;
  /** A file that is not there yet. */
  readonly create: (path: string) => Promise<void>;
  /** Text that has not reached the file. */
  readonly waiting: (path: string) => boolean;
  readonly saveAgain: (file: WorkspaceFile) => Promise<void>;
  readonly discard: (path: string) => void;
}

export function createEditing(
  app: App,
  ref: ThreadRef,
  /** The file changed, by us or by somebody else. */
  done: (path: string) => void,
): Editing {
  const { client } = app;
  const unsaved = unsavedTexts(app, ref);
  const isRefused = () => refused(app, ref.environmentId, "filesystem:write");

  /** What the other side changed, in one piece. */
  const theirChange = (base: string, theirs: string): ReadonlyArray<Line> => {
    const [before, after] = [splitLines(base), splitLines(theirs)];
    const { start, end } = changed(before, after);
    const part = (lines: ReadonlyArray<string>, sign: string, paper: "added" | "removed") =>
      lines.slice(start, lines.length - end).map((text, index): Line => ({
        spans: [
          { text: `${String(start + index + 1).padStart(5)} `, style: { ink: "quiet" } },
          { text: `${sign} ${text}`, style: { ink: paper, paper } },
        ],
        gutter: 8,
      }));
    return [...part(before, "-", "removed"), ...part(after, "+", "added")];
  };

  const save = async (
    path: string,
    base: string | null,
    text: string,
    over: string | null,
    /** It had waited, and waits again when somebody takes the saving back. */
    waited: Pick<Unsaved, "text" | "base"> | null = null,
  ) => {
    const page = app.page();
    const isHere = app.here();
    const say = unsaved.keep(path, text, base);
    const written = await app.busy(
      `Saving ${nameOf(path)}`,
      client.writeFile(ref, path, text, over),
    );
    if (written.ok) {
      unsaved.drop(path);
      if (base === null) app.say(`${nameOf(path)} is there now.`);
      // Whoever has left does not see what an undo would change on the disk.
      else if (app.page() !== page || !page.places().includes("file"))
        app.say(`${nameOf(path)} is saved.`);
      else {
        let more = "";
        const undo = async () => {
          const back = await client.writeFile(ref, path, base, written.revision);
          if (back.ok && waited !== null)
            more = ` ${unsaved.keep(path, waited.text, waited.base)}.`;
          done(path);
          // It may have been opened anew since, and then that page shows it.
          const open = app.page();
          if (open !== page && open.places().includes("file")) (open as FilePage).again();
          return back.ok ? back : { ok: false as const, message: back.message };
        };
        undoOn(app, `Edit of ${nameOf(path)}`, undo, () => more);
        app.say(`${nameOf(path)} is saved. ^Z undoes`);
      }
      done(path);
      return;
    }
    if (!written.conflict) {
      app.fail(`${written.message} ${say}.`, () => void save(path, base, text, over, waited));
      done(path);
      return;
    }
    const ask = () => conflict(path, base ?? "", text, written.theirs, say);
    if (isHere()) ask();
    else {
      done(path);
      app.fail(`${nameOf(path)} was changed while you edited it. ${say}.`, ask, "decides");
    }
  };

  const conflict = (
    path: string,
    base: string,
    mine: string,
    theirs: WorkspaceFile | null,
    say: string,
  ) => {
    done(path);
    const name = nameOf(path);
    if (theirs === null || theirs.text === null || theirs.revision === null) {
      app.open({
        kind: "choose",
        title: `${name} is not there any more`,
        text: "It was removed or replaced while you edited it. Nothing was saved.",
        answers: [
          { key: "n", label: "Decide later", run: () => {} },
          {
            key: "1",
            label: "Write it again with your text",
            run: () => void save(path, null, mine, null),
          },
          { key: "2", label: "Leave it as it is and drop your text", run: () => discard(path) },
        ],
        closed: () => unsaved.has(path) && app.say(`${say}.`),
      });
      return;
    }
    const { text: other, revision } = theirs;
    const both = merge(base, mine, other);
    const again = () => conflict(path, base, mine, theirs, say);
    app.open({
      kind: "choose",
      title: `${name} was changed while you edited it`,
      text: "Nothing was saved. Which one stays?",
      answers: [
        { key: "n", label: "Decide later", run: () => app.say(`${say}.`) },
        {
          key: "1",
          label: "Yours",
          note: "their change is lost",
          run: () => void save(path, other, mine, revision, { text: mine, base }),
        },
        { key: "2", label: "The agent's", note: "your change is lost", run: () => discard(path) },
        {
          key: "3",
          label: "Both",
          note: both.marks
            ? "the same lines changed, so your editor opens with marks"
            : "the changes are in different places and fit together",
          run: () => {
            if (both.marks)
              void edited({ ...theirs, text: other }, both.text, lineOfMarks(both.text));
            else void save(path, other, both.text, revision, { text: mine, base });
          },
        },
        {
          key: "4",
          label: "See their change first",
          run: () => {
            const lines = theirChange(base, other);
            app.open({
              kind: "text",
              title: `What changed in ${name}`,
              status: "Nothing is saved yet",
              foot: () => "Esc goes back to the choice.",
              lines: () => lines,
              closed: again,
            });
          },
        },
      ],
    });
  };
  const notWell = (kept: string | null) =>
    app.fail(
      kept === null
        ? `${editorName()} did not end well. Nothing was saved.`
        : `${editorName()} was ended before it was done. ${kept}.`,
    );
  const lineOfMarks = (text: string) =>
    text.split("\n").findIndex((line) => line.startsWith("<<<<<<< ")) + 1;

  /** Opens the editor with `text` over the file as it is now. */
  const edited = async (
    file: WorkspaceFile,
    text: string,
    line: number,
    /** What goes on is a text that had waited. */
    hadWaited = false,
  ) => {
    const base = file.text ?? "";
    let kept: string | null = null;
    const opened = unsaved.opened(file.path, base);
    const next = await editText(app, { name: file.path, text, line, opened }, (left) => {
      kept = unsaved.keep(file.path, left, base);
    });
    if (next === null) {
      notWell(kept);
      done(file.path);
      return;
    }
    if (next === base) {
      unsaved.drop(file.path);
      app.say("Nothing was changed.");
      done(file.path);
      return;
    }
    if (/^<<<<<<< yours$/mu.test(next)) {
      const say = unsaved.keep(file.path, next, base);
      app.fail(`There are still marks in the text, so nothing was saved. ${say}.`);
      return;
    }
    await save(file.path, base, next, file.revision, hadWaited ? { text: next, base } : null);
  };

  const discard = (path: string) => {
    unsaved.drop(path);
    app.say("Your text was dropped.");
    done(path);
  };

  return {
    edit: async (file, line) => {
      if (isRefused()) return;
      const reason = cannotEdit(file);
      if (reason !== null) {
        app.fail(reason);
        return;
      }
      const mine = unsaved.look(file.path);
      // Over a text that has moved on since, saving would take the other change away without a word.
      if (mine && mine.base !== file.text)
        conflict(
          file.path,
          mine.base,
          mine.text,
          file,
          unsaved.keep(file.path, mine.text, mine.base),
        );
      else await edited(file, mine?.text ?? file.text!, line, mine !== null);
    },
    create: async (path) => {
      if (isRefused()) return;
      let kept: string | null = null;
      const before = unsaved.look(path)?.text ?? "";
      const opened = unsaved.opened(path, null);
      const text = await editText(app, { name: path, text: before, line: 1, opened }, (left) => {
        // There is no file yet to press e on.
        kept = unsaved
          .keep(path, left, null)
          .replace("e goes on", "a new file of this name goes on");
      });
      if (text === null) notWell(kept);
      else if (text === "") app.say("Nothing was written, so there is no new file.");
      else await save(path, null, text, null);
    },
    waiting: unsaved.has,
    saveAgain: async (file) => {
      if (isRefused()) return;
      const mine = unsaved.look(file.path);
      if (mine === null) return;
      if (file.text === mine.base) await save(file.path, mine.base, mine.text, file.revision, mine);
      else
        conflict(
          file.path,
          mine.base,
          mine.text,
          file,
          unsaved.keep(file.path, mine.text, mine.base),
        );
    },
    discard,
  };
}
