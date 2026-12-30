import { fail, type Simulation } from "../../fake-simulate.ts";
import type { FileArea, FolderEntry, WorkspaceFile } from "./types.ts";

const ROOT = "/home/mathis/Projects/scoreboard";
const START: Readonly<Record<string, string | null>> = {
  "README.md": "# scoreboard\n\nThe scoreboard of the judo club.\n",
  "docs/Wettkampfregeln 2027.md": "# Regeln\n\nGolden Score hat kein Zeitlimit.\n",
  "public/tatami.png": null,
  "src/display/fit.ts":
    "export function fit(text: string, width: number) {\n  return measureWidth(text) <= width;\n}\n",
  "src/input/keys.ts": 'export const keys = { s: "shido", h: "hansoku" };\n',
  "src/timer/timer.ts":
    "export function remaining(timer: Timer, now: number) {\n  return timer.deadline - now;\n}\n",
};

export interface FakeFiles extends FileArea {
  /** Somebody else writes a file, or removes it with null. */
  readonly changeBehind: (path: string, text: string | null) => void;
}

/** One small project, the same in every place. */
export function fakeFiles(simulation: Simulation): FakeFiles {
  const files = new Map(Object.entries(START));
  const revision = (text: string) => `${text.length}:${text}`;
  const entry = (path: string, kind: FolderEntry["kind"], ignored = false): FolderEntry => ({
    path,
    name: path.slice(path.lastIndexOf("/") + 1),
    kind,
    ignored,
  });
  const file = (path: string): WorkspaceFile | null => {
    const text = files.get(path);
    return text === undefined
      ? null
      : {
          path,
          fullPath: `${ROOT}/${path}`,
          text,
          bytes: text === null ? 48_213 : new TextEncoder().encode(text).length,
          truncated: false,
          readOnly: text === null,
          revision: text === null ? null : revision(text),
        };
  };
  const missing = (path: string) => fail(`${path} was not found.`);
  return {
    changeBehind: (path, text) => void (text === null ? files.delete(path) : files.set(path, text)),
    listFolder: ({ environmentId }, path) =>
      simulation.act("files.list", environmentId, () => {
        const start = path === "" ? "" : `${path}/`;
        const below = [...files.keys()].filter((name) => name.startsWith(start));
        const folders = new Set(
          below.flatMap((name) => {
            const rest = name.slice(start.length);
            return rest.includes("/") ? [start + rest.slice(0, rest.indexOf("/"))] : [];
          }),
        );
        return {
          ok: true as const,
          entries: [
            ...[...folders].map((name) => entry(name, "folder")),
            ...(path === "" ? [entry("node_modules", "folder", true)] : []),
            ...below
              .filter((name) => !name.slice(start.length).includes("/"))
              .map((name) => entry(name, "file")),
          ],
          truncated: false,
        };
      }),
    findFiles: ({ environmentId }, query) =>
      simulation.act("files.find", environmentId, () => ({
        ok: true as const,
        entries: [...files.keys()]
          .filter((name) => name.toLowerCase().includes(query.trim().toLowerCase()))
          .map((name) => entry(name, "file")),
        truncated: false,
      })),
    searchText: ({ environmentId }, { query, caseSensitive }) =>
      simulation.act("files.search", environmentId, () => {
        const fold = (text: string) => (caseSensitive ? text : text.toLowerCase());
        return {
          ok: true as const,
          matches: [...files].flatMap(([path, text]) =>
            (text ?? "").split("\n").flatMap((line, index) => {
              const start = query === "" ? -1 : fold(line).indexOf(fold(query));
              return start < 0
                ? []
                : [
                    {
                      path,
                      line: index + 1,
                      text: line,
                      ranges: [{ start, end: start + query.length }],
                    },
                  ];
            }),
          ),
          truncated: false,
          note: null,
        };
      }),
    readFile: ({ environmentId }, path) =>
      simulation.act("files.read", environmentId, () => {
        const found = file(path);
        return found ? { ok: true as const, file: found } : missing(path);
      }),
    readFileBytes: ({ environmentId }, path) =>
      simulation.act("files.bytes", environmentId, () =>
        files.has(path)
          ? { ok: true as const, bytes: new TextEncoder().encode(files.get(path) ?? "PNG") }
          : missing(path),
      ),
    fileAddress: ({ environmentId }, path, purpose) =>
      simulation.act("files.address", environmentId, () =>
        files.has(path)
          ? { ok: true as const, url: `http://127.0.0.1:3773/files/${purpose}/${encodeURI(path)}` }
          : missing(path),
      ),
    folderPath: ({ environmentId }) =>
      simulation.act("files.folder", environmentId, () => ({ ok: true as const, path: ROOT })),
    writeFile: async ({ environmentId }, path, text, over) => {
      const written = await simulation.act("files.write", environmentId, () => {
        const now = file(path);
        if ((now?.revision ?? null) === over || now?.text === text) {
          files.set(path, text);
          return { ok: true as const, revision: revision(text) };
        }
        return {
          ok: false as const,
          conflict: true as const,
          theirs: now,
          message: now
            ? `${now.path} was changed in the meantime, so nothing was saved.`
            : `${path} is not there any more, so nothing was saved.`,
        };
      });
      return written.ok || "conflict" in written ? written : { ...written, conflict: false };
    },
    editors: (environmentId) =>
      simulation.act("files.editors", environmentId, () => ({
        ok: true as const,
        editors: [
          { id: "vscode" as const, label: "VS Code" },
          { id: "zed" as const, label: "Zed" },
        ],
      })),
    openInEditor: ({ environmentId }) =>
      simulation.act("files.open", environmentId, () => ({ ok: true as const })),
  };
}
