/** Checks that a process really is this person's T3 server, and finds the command line that belongs to it. Linux only. */
// oxlint-disable effecttsgo/node-builtin-import -- reads /proc before any connection exists
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { LocalServer, RunningServer } from "./local.ts";

export interface OwnerCommand {
  readonly file: string;
  readonly args: ReadonlyArray<string>;
  readonly env?: Readonly<Record<string, string>>;
}

/** `starttime` in /proc counts in these on every Linux build Node supports. */
const TICKS_PER_SECOND = 100;
/** Both times are rounded, to a second for the boot. */
const CLOCK_SLACK_MS = 2_000;
const LISTENING = "0A";

export const canCheckProcesses = () => NodeFS.existsSync("/proc/self/stat");

const proc = (pid: number, name: string) => NodeFS.readFileSync(`/proc/${pid}/${name}`, "utf8");

function processStartedAt(pid: number): number {
  const boot = /^btime (\d+)$/mu.exec(NodeFS.readFileSync("/proc/stat", "utf8"));
  const stat = proc(pid, "stat");
  // The name in parentheses can hold spaces; the start time is the 20th field after it.
  const ticks = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]);
  return Number(boot?.[1]) * 1_000 + (ticks / TICKS_PER_SECOND) * 1_000;
}

function listensOn(pid: number, port: number): boolean {
  const inodes = new Set<string>();
  for (const table of ["net/tcp", "net/tcp6"]) {
    let text: string;
    try {
      text = proc(pid, table);
    } catch {
      continue;
    }
    for (const line of text.split("\n").slice(1)) {
      const field = line.trim().split(/\s+/u);
      if (field[3] === LISTENING && Number.parseInt(field[1]?.split(":")[1] ?? "", 16) === port)
        inodes.add(`socket:[${field[9]}]`);
    }
  }
  return NodeFS.readdirSync(`/proc/${pid}/fd`).some((descriptor) => {
    try {
      return inodes.has(NodeFS.readlinkSync(`/proc/${pid}/fd/${descriptor}`));
    } catch {
      return false;
    }
  });
}

/** null when the process is this person's, already ran when it wrote its state, and owns the port. */
export function processProblem(server: RunningServer): "not yours" | "another process" | null {
  try {
    if (NodeFS.statSync(`/proc/${server.pid}`).uid !== process.getuid?.()) return "not yours";
    // A process that started after the state was written got a reused id.
    if (processStartedAt(server.pid) > Date.parse(server.startedAt) + CLOCK_SLACK_MS)
      return "another process";
    return listensOn(server.pid, Number(new URL(server.origin).port)) ? null : "another process";
  } catch {
    return "another process";
  }
}

/** Only this person or the system may have written it. */
function trusted(file: string): boolean {
  try {
    const { uid, mode } = NodeFS.statSync(file);
    return (uid === 0 || uid === process.getuid?.()) && (mode & 0o002) === 0;
  } catch {
    return false;
  }
}

const DELETED = / \(deleted\)$/u;

/** Whether an update replaced the program while the server went on running the old one. */
export function wasReplaced(pid: number): boolean {
  try {
    return DELETED.test(NodeFS.readlinkSync(`/proc/${pid}/exe`));
  } catch {
    return false;
  }
}

/** Before 0.1.10 a newer `t3` would migrate the database under the server that is still running. */
const migratesUnderServer = (version: string | null) =>
  version === null || /^0\.(?:0\.|1\.\d(?!\d))/u.test(version);

/** What the running server was started with. An update may have replaced the file, which is then its installation. */
function fromProcess(pid: number): OwnerCommand | null {
  try {
    const file = NodeFS.readlinkSync(`/proc/${pid}/exe`).replace(DELETED, "");
    // A standalone build is the command itself. Otherwise Node or Electron runs a script.
    if (/^t3(?:\.exe)?$/u.test(NodePath.basename(file)))
      return trusted(file) ? { file, args: [] } : null;
    const args = proc(pid, "cmdline").split("\0");
    const script = args.findIndex((arg) => /(?:^|[\\/])bin\.[cm]?[jt]s$/u.test(arg));
    if (script < 1 || !trusted(file)) return null;
    const electron = proc(pid, "environ").split("\0").includes("ELECTRON_RUN_AS_NODE=1");
    return {
      file,
      args: [NodePath.resolve(NodeFS.readlinkSync(`/proc/${pid}/cwd`), args[script]!)],
      ...(electron ? { env: { ELECTRON_RUN_AS_NODE: "1" } } : {}),
    };
  } catch {
    return null;
  }
}

/** The server's own command first, then what its installation keeps in the T3 home. Never a `t3` found on PATH. */
export function ownerCommands({ home, pid, version }: LocalServer): ReadonlyArray<OwnerCommand> {
  if (wasReplaced(pid) && migratesUnderServer(version)) return [];
  const running = fromProcess(pid);
  return [
    ...(running === null ? [] : [running]),
    ...[
      ...(version === null ? [] : [NodePath.join(home, "runtime", "versions", version, "t3")]),
      // Written by the desktop app.
      NodePath.join(home, "bin", "t3"),
    ]
      .filter((file) => file !== running?.file && trusted(file))
      .map((file) => ({ file, args: [] })),
  ];
}
