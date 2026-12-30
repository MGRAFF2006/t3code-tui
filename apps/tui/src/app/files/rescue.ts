/**
 * The place where a text lies while an editor has it. It is private and on the disk, with a note beside it that says whose
 * text it is, so that the next start finds it when this client was ended in between.
 */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/crypto-random-uuid -- plain file access, as for the settings
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import {
  clientIsRunning,
  fileName,
  listFiles,
  privateFolder,
  programNamed,
  readText,
  removeFile,
  thisClient,
  writeText,
} from "../../client/files.ts";
import type { App } from "../types.ts";
import { type Opened, putUnsaved } from "./unsaved.ts";
import { COMMAND } from "../../name.ts";

interface Note {
  readonly opened: Opened;
  /** The path of the text. */
  readonly path: string;
  /** What the editor was given. */
  readonly before: string;
  readonly client: string;
  /** It may outlive the client, and then the text is still being written. */
  readonly editor: string | null;
}

export interface Place {
  readonly path: string;
  readonly started: (pid: number) => void;
  /** What the editor had written, also when it only left a copy beside the file. */
  readonly left: (isKilled: boolean) => string | null;
  readonly clear: () => void;
}

/** nano takes a signal as an error of its own, but leaves what was not saved yet beside the file. */
const leftAt = (path: string, isKilled: boolean) =>
  readText(`${path}.save`) ?? (isKilled ? readText(path) : null);

export function placeFor(app: App, name: string, text: string, opened: Opened | null): Place {
  const { folder } = app.kept;
  const own = opened !== null && folder !== null;
  const inside = own
    ? privateFolder(NodePath.join(privateFolder(folder), crypto.randomUUID()))
    : NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), `${COMMAND}-`));
  // The name stays, because editors know the language by it.
  const path = NodePath.join(inside, NodePath.basename(name));
  const about = `${inside}.json`;
  const note = (editor: string | null) => {
    if (own)
      writeText(
        about,
        JSON.stringify({
          opened,
          path,
          before: fileName(text),
          client: thisClient,
          editor,
        } satisfies Note),
      );
  };
  NodeFS.writeFileSync(path, text, { mode: 0o600 });
  note(null);
  return {
    path,
    started: (pid) => note(programNamed(pid)),
    left: (isKilled) => leftAt(path, isKilled),
    clear: () => {
      removeFile(inside);
      if (own) removeFile(about);
    },
  };
}

/** Takes over what editors had written when their client was ended. Returns how many texts that were. */
export function rescueTexts({ kept }: Pick<App, "kept">): number {
  if (kept.folder === null) return 0;
  let count = 0;
  for (const about of listFiles(kept.folder, ".json"))
    try {
      const { opened, path, before, client, editor } = JSON.parse(readText(about) ?? "") as Note;
      if (clientIsRunning(client) || (editor !== null && clientIsRunning(editor))) continue;
      const text = leftAt(path, true);
      if (text !== null && fileName(text) !== before) {
        // What the disk does not take now stays where it is.
        if (putUnsaved(kept, opened, text) !== null) continue;
        count += 1;
      }
      removeFile(NodePath.dirname(path));
      removeFile(about);
    } catch {
      // Another window was faster, or the note is damaged. Then the text stays where it is.
    }
  return count;
}
