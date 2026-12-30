/** What is in a ZIP, as a list of folders and files. Enter opens a file of it to read. */
import type { ZipEntry, ZipTreeRow } from "@t3tools/client-runtime/zip/tree";
import type { ThreadRef } from "../../client/types.ts";
import { lineAgain, type LineState, lineText } from "../../ui/blocks/line.ts";
import { drawList } from "../../ui/blocks/list-draw.ts";
import {
  type Arranged,
  arrange,
  LIST_START,
  type ListState,
  markKey,
  move,
  page as turnList,
  reconcile,
  scroll,
} from "../../ui/blocks/list.ts";
import { quiet, QUIET } from "../../ui/blocks/text.ts";
import { icon } from "../../ui/icons.ts";
import { count } from "../format.ts";
import type { App, Page, Moves } from "../types.ts";
import { loadBytes } from "./bytes.ts";
import { sizeOf } from "./kinds.ts";
import { openFile } from "./open.ts";
import { unzip } from "./unzip.ts";

const LARGEST = 50 * 1024 * 1024;
const EMPTY: Arranged = { body: [], pinned: [] };

async function createArchivePage(
  app: App,
  ref: ThreadRef,
  path: string,
  entries: ReadonlyArray<ZipEntry>,
): Promise<Page> {
  const { buildZipTree, flattenZipTree } = await import("@t3tools/client-runtime/zip/tree");
  const tree = buildZipTree(entries);
  const files = entries.filter((entry) => !entry.isDirectory);
  let state: ListState = LIST_START;
  let list: Arranged = EMPTY;
  let height = 10;
  let filter: LineState | null = null;
  let typing = false;
  const folded = new Set<string>();
  const rows = (): ReadonlyArray<ZipTreeRow> =>
    flattenZipTree(tree, folded, filter ? lineText(filter) : "");
  const marked = () => rows().find(({ node }) => node.path === state.mark) ?? null;
  const set = (next: ListState) => {
    state = next;
    app.redraw();
  };
  const enter = () => {
    const node = marked()?.node;
    if (!node) return;
    if (node.entry === null) {
      if (!folded.delete(node.path)) folded.add(node.path);
      app.redraw();
      return;
    }
    openFile(app, ref, { path: `${path}/${node.path}`, line: null, bytes: node.entry.bytes });
  };
  const keepFilter = () => {
    typing = false;
    app.redraw();
  };
  const beginFilter = () => {
    filter = lineAgain(filter);
    typing = true;
    app.redraw();
  };

  const moves: Moves = {
    step: (by) => set(move(state, list, height, by)),
    turn: (by) => set(turnList(state, list, height, by)),
    edge: (to) => set(move(state, list, height, to === "start" ? -Infinity : Infinity)),
    enter: () => {
      typing = false;
      enter();
    },
    copy: () => {
      const node = marked()?.node;
      if (node) app.copy(node.path, "Path");
    },
    filter: beginFilter,
    find: beginFilter,
  };

  return {
    key: `archive:${ref.environmentId}:${ref.threadId}:${path}`,
    place: "wide",
    thread: () => ref,
    title: () => ({ text: path.slice(path.lastIndexOf("/") + 1), where: "what is inside" }),
    places: () => (typing ? ["archive:write", "archive", "write"] : ["archive", "read"]),
    hints: () =>
      typing
        ? [
            { id: "page.enter", label: "open" },
            { keys: "Tab", label: "keep the filter", run: keepFilter },
            { keys: "↑↓", label: "move" },
            { id: "page.back", label: "clear" },
          ]
        : ["page.step", { id: "page.enter", label: "open" }, "page.filter", "page.back"],
    status: () => ({
      left: [quiet(count(files.length, "file"))],
      right: [quiet(sizeOf(files.reduce((sum, file) => sum + file.sizeBytes, 0)))],
    }),
    body: (surface, view) => {
      height = surface.height;
      list = arrange(
        rows().map(({ node, depth }) => ({
          kind: "row" as const,
          key: node.path,
          icon: null,
          title: `${"  ".repeat(depth)}${node.label}${node.entry === null ? "/" : ""}`,
          tone: node.entry === null ? ("quiet" as const) : ("normal" as const),
          columns: [
            quiet(
              node.entry === null ? count(node.fileCount, "file") : sizeOf(node.entry.sizeBytes),
            ),
          ],
        })),
      );
      state = reconcile(state, list, height);
      if (list.body.length === 0) {
        surface.text(
          3,
          1,
          files.length === 0 ? "It is empty." : "No file in it is called that.",
          QUIET,
        );
        return { above: 0, below: 0 };
      }
      const { above } = drawList(surface, {
        list,
        state,
        columns: [{}],
        focused: view.active,
        callingWords: () => "",
        onClick: (key) => {
          app.focusPage();
          typing = false;
          state = markKey(state, list, height, key);
          enter();
        },
        onWheel: (by) => set(scroll(state, list, height, by)),
      });
      return { above, below: 0 };
    },
    foot: () => {
      const node = marked()?.node;
      return node
        ? [...(node.entry === null ? [icon("open"), { text: " " }] : []), { text: node.path }]
        : [];
    },
    line: () =>
      typing && filter
        ? {
            state: filter,
            placeholder: "A part of the name",
            focused: true,
            focus: () => {},
            change: (next) => {
              filter = next;
            },
          }
        : null,
    get moves() {
      return { ...moves, ...(typing && { other: keepFilter }) };
    },
    back: () => {
      if (filter === null) return false;
      filter = null;
      typing = false;
      return true;
    },
  };
}

const LEFT = "You went on before the archive was read, so it was not opened.";
export async function openArchive(app: App, ref: ThreadRef, path: string): Promise<void> {
  const isHere = app.here();
  const loaded = await app.busy("Opening the archive", loadBytes(app, ref, path, LARGEST));
  if (!loaded.ok) {
    app.fail(`${loaded.message} m has “Save a copy”.`);
    return;
  }
  if (!isHere(LEFT)) return;
  const open = async (password?: string) => {
    const stays = app.here();
    const opened = await app.busy("Opening the archive", unzip(loaded.bytes, password));
    if (opened.ok) {
      const page = await createArchivePage(app, ref, path, opened.entries);
      if (!stays(LEFT)) return opened;
      // After the line for the password is gone.
      app.clock.later(0, () => app.push(page));
    }
    return opened;
  };
  const first = await open();
  if (first.ok) return;
  if (first.password === null) {
    app.fail(first.message);
    return;
  }
  if (!isHere(LEFT)) return;
  app.open({
    kind: "ask",
    title: "Password of the archive",
    about: "It is only used to open it now and is not kept.",
    placeholder: "Password",
    secret: true,
    enter: "open",
    run: (text) => {
      if (text === "") return "Write the password.";
      return open(text).then((opened) =>
        opened.ok
          ? null
          : opened.password === "wrong"
            ? "That is not its password."
            : opened.message,
      );
    },
  });
}
