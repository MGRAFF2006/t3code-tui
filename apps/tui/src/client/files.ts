/** Private files of the terminal client. No Effect here: the first screen needs these before anything heavy loads. */
// oxlint-disable effecttsgo/node-builtin-import -- plain file access before the Effect runtime exists
import "./tests-have-no-home.ts";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { COMMAND, OLD_COMMAND } from "../name.ts";

export interface ClientFolders {
  /** Credentials and saved machines. */
  readonly config: string;
  /** Can be deleted at any time. */
  readonly cache: string;
  /** Drafts and unconfirmed messages. */
  readonly state: string;
}

/**
 * `root` puts everything under one folder, for tests and separate profiles. Who had the program under its old name keeps those
 * folders: 0.2 uses them too, in a window that is still open and after a step back.
 */
export function clientFolders(root?: string): ClientFolders {
  if (root !== undefined)
    return {
      config: NodePath.join(root, "config"),
      cache: NodePath.join(root, "cache"),
      state: NodePath.join(root, "state"),
    };
  const home = NodeOS.homedir();
  const folder = (variable: string, ...fallback: ReadonlyArray<string>) => {
    const all = process.env[variable] || NodePath.join(home, ...fallback);
    const [own, old] = [NodePath.join(all, COMMAND), NodePath.join(all, OLD_COMMAND)];
    return !NodeFS.existsSync(own) && NodeFS.existsSync(old) ? old : own;
  };
  return {
    config: folder("XDG_CONFIG_HOME", ".config"),
    cache: folder("XDG_CACHE_HOME", ".cache"),
    state: folder("XDG_STATE_HOME", ".local", "state"),
  };
}

export const isMissing = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

export function privateFolder(path: string): string {
  NodeFS.mkdirSync(path, { recursive: true, mode: 0o700 });
  NodeFS.chmodSync(path, 0o700);
  return path;
}

export function readText(path: string): string | null {
  try {
    return NodeFS.readFileSync(path, "utf8");
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** Readers see the old or the new content, never a part. */
export function writeText(path: string, contents: string): void {
  privateFolder(NodePath.dirname(path));
  const temporary = `${path}.${NodeCrypto.randomUUID()}.tmp`;
  try {
    NodeFS.writeFileSync(temporary, contents, { mode: 0o600, flag: "wx" });
    NodeFS.renameSync(temporary, path);
  } catch (error) {
    NodeFS.rmSync(temporary, { force: true });
    throw error;
  }
}

export const removeFile = (path: string) => NodeFS.rmSync(path, { force: true, recursive: true });

/** Texts by their names in one small file. What cannot be read counts as nothing, and writing it can throw. */
export function textRecord(path: string) {
  const all = (): Readonly<Record<string, string>> => {
    try {
      const saved: unknown = JSON.parse(readText(path) ?? "{}");
      return Object.fromEntries(
        Object.entries(typeof saved === "object" && saved !== null ? saved : {}).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      );
    } catch {
      return {};
    }
  };
  return {
    all,
    /** null takes it out. */
    set: (name: string, text: string | null): void => {
      const { [name]: _before, ...others } = all();
      writeText(path, JSON.stringify(text === null ? others : { ...others, [name]: text }));
    },
  };
}

/** Removes copies of attached files. */
export const dropFiles =
  (stateFolder: string) =>
  (attachments: ReadonlyArray<{ readonly id: string }>): void => {
    for (const { id } of attachments)
      removeFile(NodePath.join(stateFolder, "attachments", NodePath.basename(id)));
  };

/** Copies for a second owner under ids of their own. The files never change, so a second name for the same bytes will do. */
export const copyFiles =
  (stateFolder: string) =>
  <A extends { readonly id: string }>(attachments: ReadonlyArray<A>): ReadonlyArray<A> =>
    attachments.map((file) => {
      const folder = NodePath.join(stateFolder, "attachments");
      const from = NodePath.join(folder, NodePath.basename(file.id));
      const id = NodeCrypto.randomUUID();
      try {
        NodeFS.linkSync(from, NodePath.join(folder, id));
      } catch {
        try {
          NodeFS.copyFileSync(from, NodePath.join(folder, id));
        } catch {
          // It is gone already. Whoever uploads it says so.
          return file;
        }
      }
      return { ...file, id };
    });

export const fileName = (key: string) =>
  NodeCrypto.createHash("sha256").update(key).digest("hex").slice(0, 32);

export function listFiles(folder: string, suffix: string): ReadonlyArray<string> {
  try {
    return NodeFS.readdirSync(folder)
      .filter((name) => name.endsWith(suffix))
      .map((name) => NodePath.join(folder, name));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

/** When a process started, so a reused process id is not taken for the old process. */
function processStart(pid: number): string {
  try {
    const stat = NodeFS.readFileSync(`/proc/${pid}/stat`, "utf8");
    // The name in parentheses can hold spaces; the start time is the 20th field after it.
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? "0";
  } catch {
    return "0";
  }
}

/** Names a running program in the files that belong to it. */
export const programNamed = (pid: number): string => `${pid}-${processStart(pid)}`;
export const thisClient = programNamed(process.pid);

export function clientIsRunning(client: string): boolean {
  const [pid = "", start = "0"] = client.split("-");
  const id = Number(pid);
  if (!Number.isInteger(id) || id <= 0) return false;
  try {
    process.kill(id, 0);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EPERM")) return false;
  }
  return processStart(id) === start;
}
