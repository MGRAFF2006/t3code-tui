/** "Attach file": walks through the folders of this machine, typing filters. Enter on a folder looks inside it. */
// oxlint-disable effecttsgo/node-builtin-import -- the files of this machine, outside of any Effect runtime
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { icon } from "../../ui/icons.ts";
import { matching } from "../matching.ts";
import type { App, PickRow } from "../types.ts";

const MOST = 500;
/** Where the last one came from, for as long as the program runs. */
let last = "~/";

const expand = (path: string) => path.replace(/^~(?=\/|$)/u, NodeOS.homedir());

function list(folder: string): ReadonlyArray<NodeFS.Dirent> {
  try {
    return NodeFS.readdirSync(expand(folder), { withFileTypes: true });
  } catch {
    return [];
  }
}
const isFolder = (folder: string, entry: NodeFS.Dirent) =>
  entry.isDirectory() ||
  (entry.isSymbolicLink() &&
    NodeFS.statSync(NodePath.join(expand(folder), entry.name), {
      throwIfNoEntry: false,
    })?.isDirectory() === true);

export function pickFile(
  app: App,
  take: {
    readonly file: (path: string) => void;
    /** Only its path goes into the message, nothing is uploaded. */
    readonly folder: (path: string) => void;
  },
  start = last,
): void {
  let known: { readonly folder: string; readonly entries: ReadonlyArray<NodeFS.Dirent> } | null =
    null;
  app.open({
    kind: "pick",
    title: "Attach file",
    placeholder: "A name, or a path such as ~/Pictures/",
    text: start,
    long: true,
    enter: "attach",
    empty: "No file here is called that.",
    rows: (typed) => {
      // The line begins with a folder. Whoever types or pastes a whole path behind it means that one.
      const query = typed.replace(/^.*\/(?=[/~])/u, "");
      const slash = query.lastIndexOf("/");
      const folder = slash < 0 ? "~/" : query.slice(0, slash + 1);
      const name = query.slice(slash + 1);
      if (known?.folder !== folder) known = { folder, entries: list(folder) };
      const visible = known.entries
        .filter((entry) => name.startsWith(".") || !entry.name.startsWith("."))
        .map((entry) => ({ name: entry.name, folder: isFolder(folder, entry) }))
        .toSorted(
          (one, other) =>
            Number(one.folder) - Number(other.folder) || one.name.localeCompare(other.name),
        );
      const found = matching(visible, name, (entry) => [entry.name]).slice(0, MOST);
      const rows = found.map((entry): PickRow => ({
        key: entry.name,
        title: entry.folder ? `${entry.name}/` : entry.name,
        ...(entry.folder && { icon: icon("closed"), right: "folder" }),
        run: () => {
          if (entry.folder) pickFile(app, take, `${folder}${entry.name}/`);
          else {
            last = folder;
            take.file(expand(`${folder}${entry.name}`));
          }
        },
      }));
      return name === "" && slash > 0
        ? [
            ...rows,
            {
              key: " folder",
              title: `Mention ${folder} without uploading it`,
              run: () => take.folder(expand(folder).replace(/(?<=.)\/$/u, "")),
            },
          ]
        : rows;
    },
  });
}
