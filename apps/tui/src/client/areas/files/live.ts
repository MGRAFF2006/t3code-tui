/** Files of a workspace, through T3's own requests, so that remote machines work the same. */
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import type { AssetCreateUrlInput } from "@t3tools/contracts/assets";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { EDITORS } from "@t3tools/contracts/editor";
import type { ProjectEntry, ProjectReadFileResult } from "@t3tools/contracts/project";
import { fileContentRevision } from "@t3tools/shared/fileContentRevision";
import * as Option from "effect/Option";
import { type Asker, ask } from "../../ask.ts";
import { errorSentence, failure, notConnected } from "../../errors.ts";
import { folderOf, NO_FOLDER, type Place } from "../../place.ts";
import type { Failure } from "../../types.ts";
import type { FileArea, FolderEntry, WorkspaceFile, Written } from "./types.ts";

const FOUND = 200;
const MATCHES = 500;
const UNREADABLE = "This file could not be read.";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const entry = ({ path, kind, ignored }: ProjectEntry): FolderEntry => ({
  path,
  name: nameOf(path),
  kind: kind === "directory" ? "folder" : "file",
  ignored: ignored === true,
});
const reasonOf = (error: unknown) =>
  typeof error === "object" && error !== null && "failure" in error ? error.failure : null;

/** The server names the operation that failed; people need to know what is wrong with the file. */
function fileSentence(error: unknown, path: string, host: string, fallback: string): string {
  const name = nameOf(path);
  switch (reasonOf(error)) {
    case "workspace_path_outside_root":
    case "resolved_path_outside_root":
      return `${name} is outside of this folder, where T3 changes nothing.`;
    case "path_not_file":
      return `${name} is a folder.`;
    case "operation_failed": {
      const { operation } = error as { readonly operation?: string };
      return operation === "realpath-target" || operation === "open" || operation === "stat"
        ? `${name} is not there, or T3 may not read it.`
        : operation === "write-file" || operation === "make-directory"
          ? `${name} could not be written. Check its permissions and the free disk space.`
          : fallback;
    }
    default:
      return errorSentence(error, host, fallback);
  }
}

export function createFiles(services: Asker): FileArea {
  const { atoms, registry, hostLabel } = services;
  const { requests } = atoms;

  const inFolder = async <A>(
    place: Place,
    work: (environmentId: EnvironmentId, cwd: string) => Promise<A | Failure>,
  ): Promise<A | Failure> => {
    const folder = folderOf(services, place);
    return folder === null ? failure(NO_FOLDER) : work(folder.environmentId, folder.cwd);
  };

  const fileFrom = (cwd: string, path: string, read: ProjectReadFileResult): WorkspaceFile => {
    const writable = !read.truncated && read.readOnly !== true && !path.startsWith("/");
    return {
      path: read.relativePath,
      fullPath: path.startsWith("/") ? path : `${cwd}/${read.relativePath}`,
      text: read.contents,
      bytes: read.byteLength,
      truncated: read.truncated,
      readOnly: !writable,
      revision: writable ? fileContentRevision(read.contents) : null,
    };
  };

  const readFile: FileArea["readFile"] = (place, path) =>
    inFolder(place, async (environmentId, cwd) => {
      const result = await runAtomCommand(
        registry,
        requests.readFile,
        { environmentId, input: { cwd, relativePath: path } },
        { reportFailure: false },
      );
      if (result._tag === "Success")
        return { ok: true as const, file: fileFrom(cwd, path, result.value) };
      const host = hostLabel(environmentId);
      if (isAtomCommandInterrupted(result)) return failure(notConnected(host));
      const error = squashAtomCommandFailure(result);
      if (reasonOf(error) !== "binary_file")
        return failure(fileSentence(error, path, host, UNREADABLE));
      return {
        ok: true as const,
        file: {
          path,
          fullPath: path.startsWith("/") ? path : `${cwd}/${path}`,
          text: null,
          bytes: 0,
          truncated: false,
          readOnly: true,
          revision: null,
        },
      };
    });

  return {
    readFile,
    listFolder: (place, path) =>
      inFolder(place, async (environmentId, cwd) => {
        const listed = await ask(
          services,
          requests.listEntries,
          environmentId,
          { cwd, directoryPath: path },
          "This folder could not be read.",
        );
        if (!listed.ok) return listed;
        const entries = listed.value.entries.map(entry);
        return {
          ok: true as const,
          entries: [
            ...entries.filter(({ kind }) => kind === "folder"),
            ...entries.filter(({ kind }) => kind === "file"),
          ],
          truncated: listed.value.truncated,
        };
      }),
    findFiles: (place, query) =>
      inFolder(place, async (environmentId, cwd) => {
        const found = await ask(
          services,
          atoms.searchEntries,
          environmentId,
          { cwd, query: query.trim(), limit: FOUND },
          "The files could not be searched.",
        );
        return found.ok
          ? {
              ok: true as const,
              entries: found.value.entries.map(entry),
              truncated: found.value.truncated,
            }
          : found;
      }),
    searchText: (place, { query, caseSensitive, wholeWord, regex }) =>
      inFolder(place, async (environmentId, cwd) => {
        if (query === "") return { ok: true as const, matches: [], truncated: false, note: null };
        const found = await ask(
          services,
          requests.searchContents,
          environmentId,
          {
            cwd,
            query,
            limit: MATCHES,
            caseSensitive: caseSensitive === true,
            wholeWord: wholeWord === true,
            useRegex: regex === true,
          },
          "The files could not be searched.",
        );
        if (!found.ok) return found;
        const { matches, truncated, regexFallbackError } = found.value;
        return {
          ok: true as const,
          matches: matches.map(({ path, lineNumber, lineContent, matchRanges }) => ({
            path,
            line: lineNumber,
            text: lineContent,
            ranges: matchRanges,
          })),
          truncated,
          note: regexFallbackError ?? null,
        };
      }),
    readFileBytes: (place, path) =>
      inFolder(place, async (environmentId, cwd) => {
        const read = await ask(
          services,
          requests.readFile,
          environmentId,
          { cwd, relativePath: path, encoding: "base64" },
          UNREADABLE,
        );
        if (!read.ok) return read;
        return read.value.truncated
          ? failure("This file is too large to fetch here. Open it in the browser.")
          : {
              ok: true as const,
              bytes: new Uint8Array(Buffer.from(read.value.contents, "base64")),
            };
      }),
    fileAddress: async (place, path, purpose) => {
      const folder = folderOf(services, place);
      if (folder === null) return failure(NO_FOLDER);
      const { environmentId, cwd } = folder;
      const keep = purpose === "keep" ? { disposition: "attachment" as const } : {};
      // A page finds the files beside it only as a file of the workspace.
      const isPage = purpose === "look" && !path.startsWith("/") && /\.html?$/iu.test(path);
      const resource: AssetCreateUrlInput["resource"] =
        "threadId" in place && place.repository === undefined
          ? isPage
            ? { _tag: "workspace-file", threadId: place.threadId, path }
            : { _tag: "media-file", threadId: place.threadId, path, ...keep }
          : { _tag: "draft-workspace-file", cwd, path, ...keep };
      const no = `${nameOf(path)} cannot be opened in the browser.`;
      const address = await ask(services, atoms.createAssetUrl, environmentId, { resource }, no);
      if (!address.ok) return address;
      const base = Option.getOrNull(
        registry.get(atoms.session.preparedConnectionValueAtom(environmentId)),
      )?.httpBaseUrl;
      const url = base === undefined ? null : resolveAssetUrl(base, address.value.relativeUrl);
      return url === null ? failure(no) : { ok: true as const, url };
    },
    folderPath: (place) =>
      inFolder(place, async (_environmentId, cwd) => ({ ok: true as const, path: cwd })),
    writeFile: async (place, path, text, over): Promise<Written> => {
      const no = (message: string): Written => ({ ok: false, conflict: false, message });
      const folder = folderOf(services, place);
      if (folder === null) return no(NO_FOLDER);
      const { environmentId, cwd } = folder;
      const host = hostLabel(environmentId);
      const conflict = (theirs: WorkspaceFile | null): Written => ({
        ok: false,
        conflict: true,
        theirs,
        message: theirs
          ? `${nameOf(path)} was changed in the meantime, so nothing was saved.`
          : `${nameOf(path)} is not there any more, so nothing was saved.`,
      });
      if (over === null) {
        // The server cannot create a file only if it is new, so this is asked first.
        const there = await ask(
          services,
          requests.readFile,
          environmentId,
          { cwd, relativePath: path, allowMissing: true, encoding: "base64" },
          UNREADABLE,
        );
        if (there.ok && there.value.exists !== false) {
          const now = await readFile(place, path);
          return now.ok ? conflict(now.file) : no(now.message);
        }
      }
      const result = await runAtomCommand(
        registry,
        requests.writeFile,
        {
          environmentId,
          input: {
            cwd,
            relativePath: path,
            contents: text,
            ...(over === null ? {} : { ifRevisions: [over] }),
          },
        },
        { reportFailure: false },
      );
      if (result._tag === "Success") return { ok: true, revision: fileContentRevision(text) };
      if (isAtomCommandInterrupted(result)) return no(notConnected(host));
      const error = squashAtomCommandFailure(result);
      if (reasonOf(error) !== "changed_on_disk")
        return no(fileSentence(error, path, host, "This file could not be saved."));
      const now = await readFile(place, path);
      return conflict(now.ok ? now.file : null);
    },
    editors: async (environmentId) => {
      const available = registry.get(atoms.server.configValueAtom(environmentId))?.availableEditors;
      return available === undefined
        ? failure(`${hostLabel(environmentId)} has not told yet which editors it has.`)
        : {
            ok: true,
            editors: EDITORS.flatMap(({ id, label }) =>
              available.includes(id) ? [{ id, label }] : [],
            ),
          };
    },
    openInEditor: (place, path, { editor, line, column }) =>
      inFolder(place, async (environmentId, cwd) => {
        const opened = await ask(
          services,
          requests.openInEditor,
          environmentId,
          {
            cwd: path.startsWith("/") ? path : `${cwd}/${path}`,
            editor,
            position: {
              ...(line === undefined ? {} : { line }),
              ...(column === undefined ? {} : { column }),
            },
            projectRoot: cwd,
          },
          "The editor could not be started.",
        );
        return opened.ok ? { ok: true as const } : opened;
      }),
  };
}
