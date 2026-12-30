/** The ways to a file: from the pick, from a text that names it, or by its path. */
import type { ThreadRef } from "../../client/types.ts";
import type { App } from "../types.ts";
import { createFilePage, type FilePage, type Target } from "./page.ts";
import type { FileReference } from "./references.ts";

export function openFile(app: App, ref: ThreadRef, target: Target): FilePage {
  const page = createFilePage(app, ref, target);
  app.push(page);
  return page;
}

/** `src/clock.ts:12`, `clock.ts#L12` or a plain path. */
export function placeIn(text: string): { readonly path: string; readonly line: number | null } {
  const found = /^(.+?)(?::(\d+)(?::\d+|-\d+)?|#L(\d+)\S*)$/u.exec(text);
  return found === null
    ? { path: text, line: null }
    : { path: found[1]!, line: Number(found[2] ?? found[3]) };
}

/** Opens the file a text names, or asks which one. */
export function openNamed(app: App, ref: ThreadRef, files: ReadonlyArray<FileReference>): void {
  const open = (file: FileReference) => void openFile(app, ref, { ...file, named: true });
  if (files.length === 1) {
    open(files[0]!);
    return;
  }
  app.open({
    kind: "pick",
    title: "Files named here",
    placeholder: "Which file?",
    enter: "open",
    rows: (query) =>
      files
        .filter(({ path }) => path.toLowerCase().includes(query.trim().toLowerCase()))
        .map((file) => ({
          key: `${file.path}:${file.line}`,
          title: file.path,
          path: true,
          ...(file.line !== null && { right: `line ${file.line}` }),
          run: () => open(file),
        })),
  });
}
