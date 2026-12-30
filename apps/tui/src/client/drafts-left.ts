/** The last resort for drafts: a file of their own when the program ends while another one holds the database. */
// oxlint-disable effecttsgo/node-builtin-import -- runs before the Effect runtime exists
import * as NodePath from "node:path";
import { clientIsRunning, fileName, listFiles, readText, removeFile, writeText } from "./files.ts";
import type { Attachment } from "./types.ts";

interface Leaving {
  /** Machines that were removed here, whose drafts were not deleted yet. */
  readonly forgotten: ReadonlyArray<string>;
  /** An empty one was sent or cleared, and the disk may still hold what it said before. */
  readonly drafts: ReadonlyArray<{
    readonly key: string;
    readonly client: string;
    readonly text: string;
    readonly attachments: ReadonlyArray<Attachment>;
  }>;
}
export interface LeftBehind extends Leaving {
  readonly remove: () => void;
}

const FOLDER = "drafts-left";
const SUFFIX = ".json";

export function leaveBehind(stateFolder: string, client: string, leaving: Leaving): void {
  if (leaving.drafts.length === 0 && leaving.forgotten.length === 0) return;
  try {
    writeText(
      NodePath.join(stateFolder, FOLDER, `${fileName(client)}${SUFFIX}`),
      JSON.stringify({ client, ...leaving }),
    );
  } catch {
    // The disk takes nothing at all.
  }
}

/** What clients that are gone left. A damaged file stays where it is. */
export function leftBehind(stateFolder: string): ReadonlyArray<LeftBehind> {
  const folder = NodePath.join(stateFolder, FOLDER);
  return listFiles(folder, SUFFIX).flatMap((path) => {
    try {
      const { client, forgotten, drafts } = JSON.parse(readText(path) ?? "") as Leaving & {
        client: string;
      };
      return clientIsRunning(client) ? [] : [{ forgotten, drafts, remove: () => removeFile(path) }];
    } catch {
      return [];
    }
  });
}
