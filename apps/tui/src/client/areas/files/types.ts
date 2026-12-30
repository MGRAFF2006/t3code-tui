import type { EditorId } from "@t3tools/contracts/editor";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Place } from "../../place.ts";
import type { Failure, Result } from "../../types.ts";

export interface FolderEntry {
  /** From the place's folder. */
  readonly path: string;
  readonly name: string;
  readonly kind: "file" | "folder";
  /** Git ignores it. */
  readonly ignored: boolean;
}

export interface WorkspaceFile {
  /** From the place's folder, or absolute for a file outside of it. */
  readonly path: string;
  /** Absolute, on that machine. */
  readonly fullPath: string;
  /** null for a file that is not text. */
  readonly text: string | null;
  readonly bytes: number;
  /** The server sent only the start. Such a file cannot be written. */
  readonly truncated: boolean;
  readonly readOnly: boolean;
  /** Names exactly this text, for `writeFile`. null when it cannot be written. */
  readonly revision: string | null;
}

export type Written =
  | { readonly ok: true; readonly revision: string }
  /** Someone else changed it. Nothing was written. `theirs` is what is there now, null when it was deleted. */
  | (Failure & { readonly conflict: true; readonly theirs: WorkspaceFile | null })
  | (Failure & { readonly conflict: false });

export interface TextSearch {
  readonly query: string;
  readonly caseSensitive?: boolean;
  readonly wholeWord?: boolean;
  readonly regex?: boolean;
}
export interface TextMatch {
  readonly path: string;
  readonly line: number;
  readonly text: string;
  /** Where in `text` it matches, by character. */
  readonly ranges: ReadonlyArray<{ readonly start: number; readonly end: number }>;
}

type Answer<A> = Promise<({ readonly ok: true } & A) | Failure>;

export interface FileArea {
  /** One folder, folders first. "" is the place's own. */
  listFolder(
    place: Place,
    path: string,
  ): Answer<{ readonly entries: ReadonlyArray<FolderEntry>; readonly truncated: boolean }>;
  /** Files and folders by name, the best matches first. */
  findFiles(
    place: Place,
    query: string,
  ): Answer<{ readonly entries: ReadonlyArray<FolderEntry>; readonly truncated: boolean }>;
  searchText(
    place: Place,
    search: TextSearch,
  ): Answer<{
    readonly matches: ReadonlyArray<TextMatch>;
    readonly truncated: boolean;
    /** Why the pattern was searched as plain text instead. */
    readonly note: string | null;
  }>;
  readFile(place: Place, path: string): Answer<{ readonly file: WorkspaceFile }>;
  /** The exact bytes, to save a copy or to hand it to another program. */
  readFileBytes(place: Place, path: string): Answer<{ readonly bytes: Uint8Array }>;
  /**
   * An address where a browser gets the file for a while: to look at, or to keep. T3 only shows what browsers can show,
   * such as pictures, PDF, HTML, sound and film. Everything can be kept.
   */
  fileAddress(
    place: Place,
    path: string,
    purpose: "look" | "keep",
  ): Answer<{ readonly url: string }>;
  /** The folder's own path on that machine. */
  folderPath(place: Place): Answer<{ readonly path: string }>;
  /** Replaces the text called `over`, null for a new file. To overwrite a conflict, pass `theirs.revision`. */
  writeFile(place: Place, path: string, text: string, over: string | null): Promise<Written>;
  /** Graphical editors on that machine, the first one is T3's own order. */
  editors(environmentId: EnvironmentId): Answer<{
    readonly editors: ReadonlyArray<{ readonly id: EditorId; readonly label: string }>;
  }>;
  /** Opens the file on the screen of that machine, not here. */
  openInEditor(
    place: Place,
    path: string,
    at: { readonly editor: EditorId; readonly line?: number; readonly column?: number },
  ): Promise<Result>;
}
