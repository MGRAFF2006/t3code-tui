/** Private files of the terminal client. No Effect here: the first screen needs these before anything heavy loads. */
// oxlint-disable effecttsgo/node-builtin-import -- plain file access before the Effect runtime exists
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

export interface ClientFolders {
  /** Credentials and saved machines. */
  readonly config: string;
  /** Can be deleted at any time. */
  readonly cache: string;
  /** Drafts and unconfirmed messages. */
  readonly state: string;
}

/** `root` puts everything under one folder, for tests and separate profiles. */
export function clientFolders(root?: string): ClientFolders {
  if (root !== undefined)
    return {
      config: NodePath.join(root, "config"),
      cache: NodePath.join(root, "cache"),
      state: NodePath.join(root, "state"),
    };
  const home = NodeOS.homedir();
  const folder = (variable: string, ...fallback: ReadonlyArray<string>) =>
    NodePath.join(process.env[variable] || NodePath.join(home, ...fallback), "t3-tui");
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

/** Names this running client in the files it owns. */
export const thisClient = `${process.pid}-${processStart(process.pid)}`;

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

const LOCK_WAIT_MS = 5_000;

/** Runs `change` while no other client changes the same file. A lock of a dead client is taken over. */
export function withFileLock<A>(path: string, change: () => A): A {
  const lock = `${path}.lock`;
  privateFolder(NodePath.dirname(path));
  const deadline = performance.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      NodeFS.writeFileSync(lock, thisClient, { mode: 0o600, flag: "wx" });
      break;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
      const owner = readText(lock);
      if (owner !== null && owner !== "" && !clientIsRunning(owner)) removeFile(lock);
      else if (performance.now() > deadline)
        throw new Error(
          "Another terminal client is holding the saved machines. Close it, then try again.",
          {
            cause: error,
          },
        );
      else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try {
    return change();
  } finally {
    removeFile(lock);
  }
}
