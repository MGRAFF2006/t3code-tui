/** Texts the pages keep on this machine: what was written and not sent, and saved views. */
// oxlint-disable effecttsgo/node-builtin-import -- plain file access, as for the settings
import * as NodePath from "node:path";
import { clientFolders, fileName, readText, removeFile, writeText } from "../client/files.ts";

export interface Kept {
  readonly read: (name: string) => string | null;
  /** null removes it. Returns a sentence when it could not be saved. */
  readonly write: (name: string, text: string | null) => string | null;
}

export function keptFiles(folder?: string): Kept {
  const pathOf = (name: string) =>
    NodePath.join(clientFolders(folder).state, "kept", `${fileName(name)}.txt`);
  return {
    read: (name) => {
      try {
        return readText(pathOf(name));
      } catch {
        return null;
      }
    },
    write: (name, text) => {
      try {
        if (text === null) removeFile(pathOf(name));
        else writeText(pathOf(name), text);
        return null;
      } catch (error) {
        return `It could not be saved: ${error instanceof Error ? error.message : name}`;
      }
    },
  };
}

export function keptInMemory(): Kept {
  const all = new Map<string, string>();
  return {
    read: (name) => all.get(name) ?? null,
    write: (name, text) => {
      if (text === null) all.delete(name);
      else all.set(name, text);
      return null;
    },
  };
}
