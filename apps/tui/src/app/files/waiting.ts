/** Edits that never reached their files, in one list: whoever has forgotten the file still finds the text. */
import type { App, PickRow } from "../types.ts";
import { age, count } from "../format.ts";
import { createEditing } from "./edit.ts";
import { openFile } from "./open.ts";
import { rescueTexts } from "./rescue.ts";
import { folderOf, type UnsavedFile, unsavedFiles } from "./unsaved.ts";

/** Any thread of the folder will do, when the one it was written from is gone. */
const threadFor = (app: App, { ref, folder }: UnsavedFile) =>
  app.rowOf(ref) ?? app.overview().threads.find((row) => folderOf(app, row.ref) === folder) ?? null;

function goTo(app: App, file: UnsavedFile): void {
  const row = threadFor(app, file);
  if (row === null) {
    const text = app.kept.read(file.name);
    const [last] =
      text === null ? [] : (JSON.parse(text) as ReadonlyArray<{ text: string }>).slice(-1);
    if (last) app.copy(last.text, `Your text for ${file.path}`);
    return;
  }
  if (file.isMessage) return app.openThread(row.ref);
  const open = (path: string) => void openFile(app, row.ref, { path, line: null });
  if (file.isNew) void createEditing(app, row.ref, open).create(file.path);
  else open(file.path);
}

export function openUnsaved(app: App): void {
  app.open({
    kind: "pick",
    title: "Unsaved edits",
    placeholder: "Which file?",
    enter: "open",
    empty: "No edit waits.",
    rows: (query) =>
      unsavedFiles(app)
        .filter(({ path }) => path.toLowerCase().includes(query.trim().toLowerCase()))
        .map((file): PickRow => ({
          key: file.name,
          title: file.isMessage ? `Message in “${file.path}”` : file.path,
          path: !file.isMessage,
          note: threadFor(app, file)?.projectTitle ?? "its thread is gone, Enter copies the text",
          right: age(file.at, app.clock.now()),
          run: () => goTo(app, file),
        })),
  });
}

/** At the start: takes over what a killed client left in an editor, and says that something waits. */
export function noteUnsaved(app: App): void {
  rescueTexts(app);
  const all = unsavedFiles(app);
  const [message] = all.filter(({ isMessage }) => isMessage);
  const { length } = all.filter(({ isMessage }) => !isMessage);
  if (message)
    app.whenQuiet(`What you wrote in your editor waits in “${message.path}”. Open it there.`);
  if (length > 0)
    app.whenQuiet(
      `${count(length, "edit of a file is", "edits of files are")} not saved. ^K “Unsaved edits” has ${length === 1 ? "it" : "them"}.`,
    );
}
