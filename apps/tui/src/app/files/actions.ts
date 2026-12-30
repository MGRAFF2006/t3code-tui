/** The way to the files of a thread, and what can be done with the one that is open. */
import type { ThreadRef } from "../../client/types.ts";
import type { Conversation } from "../conversation/types.ts";
import { needing } from "../rights.ts";
import type { Action, App } from "../types.ts";
import { openArchive } from "./archive.ts";
import { isArchive } from "./kinds.ts";
import { cannotEdit } from "./edit.ts";
import { unsavedFiles } from "./unsaved.ts";
import { openUnsaved } from "./waiting.ts";
import { lastClosed, takeClosed } from "./known.ts";
import { filesIn } from "./named.ts";
import { openFile, openNamed } from "./open.ts";
import type { FilePage } from "./page.ts";
import { openFiles } from "./pick.ts";
import type { FileReference } from "./references.ts";
import { saveCopy } from "./save.ts";

const READ = ["file:read"];
const NO_THREAD = "Open a thread first. Its files are shown here.";

const fileOf = (app: App): FilePage | null => {
  const page = app.page();
  return page.places().includes("file") ? (page as FilePage) : null;
};
const threadOf = (app: App): ThreadRef | null => app.page().thread?.() ?? null;
const onFile = (test: (page: FilePage) => boolean | string) => (app: App) => {
  const page = fileOf(app);
  return page === null || page.file() === null ? false : test(page);
};
const withFile = (run: (page: FilePage, app: App) => void) => (app: App) => {
  const page = fileOf(app);
  if (page) run(page, app);
};
/** What the marked message or call names, on a page that knows. */
const named = (app: App): ReadonlyArray<FileReference> => {
  const page = app.page();
  if (!page.places().includes("conversation:read")) return [];
  const item = (page as Conversation).markedItem();
  return item?.kind === "entry" ? filesIn(item.entry) : [];
};

async function openInEditor(page: FilePage, app: App): Promise<void> {
  const ref = page.thread();
  const isHere = app.here();
  const found = await app.client.editors(ref.environmentId);
  if (!found.ok || found.editors.length === 0) {
    app.fail(
      found.ok ? "T3 found no editor on that machine. e uses your $EDITOR here." : found.message,
    );
    return;
  }
  const { editors } = found;
  const open = ({ id, label }: (typeof editors)[number]) => {
    const line = page.range()?.[0];
    void app.act(
      () => app.client.openInEditor(ref, page.path(), { editor: id, ...(line && { line }) }),
      { say: `Opened in ${label}.` },
    );
  };
  const usual = editors.find(({ id }) => id === app.settings().editor);
  if (usual) {
    open(usual);
    return;
  }
  if (!isHere("You went on before the editors were known, so none was opened.")) return;
  app.open({
    kind: "pick",
    title: `Open ${page.path()} on the screen of that machine`,
    placeholder: "Which editor?",
    enter: "open",
    rows: (query) =>
      editors
        .filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
        .map((editor) => ({
          key: editor.id,
          title: editor.label,
          run: () => {
            app.change({ editor: editor.id });
            open(editor);
          },
        })),
  });
}

export const fileActions: ReadonlyArray<Action> = needing(
  // An editor on the screen of that machine is a program that is started there.
  { "file.edit": "filesystem:write", "file.editor": "orchestration:operate" },
  [
    {
      id: "file.open",
      name: "Files",
      terms: ["open file", "browse", "tree", "folder", "explorer"],
      keys: ["ctrl+p"],
      hint: "files",
      help: "files of the thread",
      when: (app) => threadOf(app) !== null || NO_THREAD,
      run: (app) => {
        const ref = threadOf(app);
        if (ref) openFiles(app, ref);
      },
    },
    {
      id: "file.search",
      name: "Search in files",
      terms: ["grep", "find in files", "contents", "project"],
      when: (app) => threadOf(app) !== null || NO_THREAD,
      run: (app) => {
        const ref = threadOf(app);
        if (ref) openFiles(app, ref, { mode: "text" });
      },
    },
    {
      id: "file.reopen",
      name: () => `Reopen ${lastClosed()?.path.split("/").at(-1) ?? "the last file"}`,
      terms: ["closed", "view", "file", "back"],
      when: () => lastClosed() !== null,
      run: (app) => {
        const file = takeClosed();
        if (file) openFile(app, file.ref, { path: file.path, line: file.line });
      },
    },
    {
      id: "file.unsaved",
      name: "Unsaved edits",
      terms: ["not saved", "kept", "lost", "my text", "conflict", "nano", "vim"],
      when: (app) => unsavedFiles(app).length > 0,
      run: openUnsaved,
    },
    {
      id: "file.archive",
      name: "Look inside",
      terms: ["zip", "archive", "unpack"],
      where: READ,
      on: "file:any",
      hint: "look inside",
      when: onFile((page) => isArchive(page.path()) && page.bytes() === null),
      run: withFile((page, app) => void openArchive(app, page.thread(), page.path())),
    },
    {
      id: "file.named",
      name: "Open the file named here",
      terms: ["path", "reference", "citation"],
      on: "message",
      when: (app) => named(app).length > 0,
      run: (app) => {
        const ref = threadOf(app);
        if (ref) openNamed(app, ref, named(app));
      },
    },
    {
      id: "file.comment",
      name: "Comment on this line",
      keys: ["i"],
      where: READ,
      on: "file:any",
      hint: "comment",
      help: "comment on the line",
      when: onFile(
        (page) => page.comment() === null && (page.isText() || page.formatted() === true),
      ),
      run: withFile((page) => page.beginComment()),
    },
    {
      id: "file.edit",
      name: (app) => (fileOf(app)?.hasUnsaved() ? "Go on with my text" : "Edit this file"),
      terms: ["$EDITOR", "vim", "nano", "helix", "write"],
      keys: ["e"],
      where: READ,
      on: "file:any",
      hint: (app) => (fileOf(app)?.hasUnsaved() ? "go on" : "edit"),
      help: "edit in your $EDITOR",
      when: onFile((page) => {
        const file = page.file();
        if (page.comment() !== null || file === null || file.text === null) return false;
        return cannotEdit(file) ?? true;
      }),
      run: withFile((page) => page.edit()),
    },
    {
      id: "file.drop",
      name: "Drop my text",
      terms: ["discard", "unsaved", "edit"],
      where: READ,
      on: "file:any",
      danger: true,
      when: onFile((page) => page.hasUnsaved()),
      run: withFile((page) => page.dropText()),
    },
    {
      id: "file.editComment",
      name: "Change the comment",
      keys: ["e"],
      where: READ,
      on: "fileComment",
      hint: "edit",
      when: onFile((page) => page.comment() !== null),
      run: withFile((page) => page.moves?.enter?.()),
    },
    {
      id: "file.removeComment",
      name: "Remove the comment",
      keys: ["x"],
      where: READ,
      on: "fileComment",
      hint: "remove",
      help: "remove your comment",
      when: onFile((page) => page.comment() !== null),
      run: withFile((page) => page.removeComment()),
    },
    {
      id: "file.extend",
      keys: ["shift+up", "shift+down"],
      shown: "Shift+↑↓",
      where: READ,
      help: "several lines",
      when: onFile((page) => page.isText()),
      run: (app, key) => fileOf(app)?.extend(key === "shift+up" ? -1 : 1),
    },
    {
      id: "file.formatted",
      name: (app) => (fileOf(app)?.formatted() ? "Show as it is written" : "Show formatted"),
      terms: ["markdown", "preview", "source", "table"],
      keys: ["o"],
      where: READ,
      on: "file:any",
      hint: (app) => (fileOf(app)?.formatted() ? "as written" : "formatted"),
      help: "formatted, or as it is written",
      when: onFile((page) => page.formatted() !== null),
      run: withFile((page) => page.toggleFormatted()),
    },
    {
      id: "file.browser",
      name: "Open in the browser",
      keys: ["b"],
      where: READ,
      on: "file:any",
      hint: "browser",
      help: "open in the browser",
      when: onFile(() => true),
      run: withFile((page) => page.inBrowser()),
    },
    {
      id: "file.copyPath",
      name: "Copy path",
      where: READ,
      on: "file:any",
      when: onFile(() => true),
      run: withFile((page, app) => app.copy(page.path(), "Path")),
    },
    {
      id: "file.copyFullPath",
      name: "Copy full path",
      terms: ["absolute"],
      where: READ,
      on: "file:any",
      when: onFile(() => true),
      run: withFile((page, app) => app.copy(page.file()?.fullPath ?? page.path(), "Full path")),
    },
    {
      id: "file.copyReference",
      name: "Copy path and line",
      terms: ["reference", "citation"],
      where: READ,
      on: "file:any",
      when: onFile((page) => page.range() !== null),
      run: withFile((page, app) => {
        const [from, to] = page.range() ?? [1, 1];
        app.copy(`${page.path()}:${from}${from === to ? "" : `-${to}`}`, "Path and line");
      }),
    },
    {
      id: "file.copyAll",
      name: "Copy the whole file",
      terms: ["contents"],
      where: READ,
      on: "file:any",
      when: onFile((page) => {
        const file = page.file();
        if (file?.text == null) return false;
        return file.truncated ? "Only its start is here. “Save a copy” has all of it." : true;
      }),
      run: withFile((page, app) => app.copy(page.file()?.text ?? "", "File")),
    },
    {
      id: "file.editor",
      name: "Open in editor",
      terms: ["vs code", "cursor", "zed", "external"],
      where: READ,
      on: "file:any",
      when: onFile(() => true),
      run: withFile((page, app) => void openInEditor(page, app)),
    },
    {
      id: "file.save",
      name: "Save a copy",
      terms: ["download", "export"],
      where: READ,
      on: "file:any",
      when: onFile(() => true),
      run: withFile((page, app) => saveCopy(app, page.thread(), page.path(), page.bytes())),
    },
    {
      id: "file.folder",
      name: "Show its folder",
      terms: ["reveal", "directory"],
      where: READ,
      on: "file:any",
      when: onFile((page) => !page.path().startsWith("/")),
      run: withFile((page, app) => {
        const path = page.path();
        openFiles(app, page.thread(), { text: path.slice(0, path.lastIndexOf("/") + 1) });
      }),
    },
    {
      id: "file.again",
      name: "Read the file again",
      terms: ["refresh", "reload"],
      where: READ,
      on: "file:any",
      when: onFile(() => true),
      run: withFile((page) => page.again()),
    },
  ],
  (app) => threadOf(app)?.environmentId,
);
