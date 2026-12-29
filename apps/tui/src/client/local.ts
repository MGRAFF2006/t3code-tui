/** Finds the T3 server of this machine and gets a one-time pairing code from its owner's own command line. */
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- plain host access before any connection exists
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSettingsWriteScope,
  AuthTerminalReadScope,
} from "@t3tools/contracts/auth";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@t3tools/contracts/environment";
import { readText } from "./files.ts";
import type { Failure } from "./types.ts";

/**
 * Read threads, work in them, see whether a terminal runs, and save "always allow in this project",
 * which the server stores as a setting. Nothing else is asked for.
 */
const SCOPES = [
  AuthOrchestrationReadScope,
  AuthOrchestrationOperateScope,
  AuthTerminalReadScope,
  AuthSettingsWriteScope,
];
const PROBE_TIMEOUT_MS = 3_000;
const COMMAND_TIMEOUT_MS = 30_000;

export interface LocalServer {
  readonly home: string;
  readonly origin: string;
  readonly environmentId: string;
  readonly pid: number;
  /** Changes with every start of the server. */
  readonly startedAt: string;
  readonly version: string | null;
}

interface OwnerCommand {
  readonly file: string;
  readonly args: ReadonlyArray<string>;
  readonly env?: Readonly<Record<string, string>>;
}

const failure = (message: string): Failure => ({ ok: false, message });
const NOT_RUNNING =
  "No T3 Code server runs on this machine. Open T3 Code or run `t3 serve`, then try again.";

export const t3Home = (override?: string) =>
  NodePath.resolve(override ?? (process.env.T3CODE_HOME || NodePath.join(NodeOS.homedir(), ".t3")));

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

function parse(text: string | null): Record<string, unknown> {
  try {
    return record(JSON.parse(text ?? "null"));
  } catch {
    return {};
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

/** What the server wrote about itself, without asking it. */
export function readRunningServer(
  home: string,
): Pick<LocalServer, "origin" | "pid" | "startedAt" | "version"> | null {
  let text: string | null;
  try {
    text = readText(NodePath.join(home, "userdata", "server-runtime.json"));
  } catch {
    return null;
  }
  const { origin, pid, startedAt, serverVersion } = parse(text);
  if (typeof origin !== "string" || typeof pid !== "number" || !URL.canParse(origin)) return null;
  if (!isAlive(pid)) return null;
  return {
    origin: new URL(origin).origin,
    pid,
    startedAt: String(startedAt),
    version: typeof serverVersion === "string" ? serverVersion : null,
  };
}

export async function findLocalServer(home: string): Promise<LocalServer | Failure> {
  const running = readRunningServer(home);
  if (running === null) return failure(NOT_RUNNING);
  let descriptor: Record<string, unknown>;
  try {
    const response = await fetch(`${running.origin}/.well-known/t3/environment`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      redirect: "error",
    });
    if (!response.ok) return failure(NOT_RUNNING);
    descriptor = record(await response.json());
  } catch {
    return failure("T3 Code on this machine does not answer. It may still be starting; try again.");
  }
  const { environmentId, orchestrationProtocolVersion: protocol = 1 } = descriptor;
  // A reused process id or port can belong to something else. Nothing secret is sent before this.
  const expected = readText(NodePath.join(home, "userdata", "environment-id"))?.trim();
  if (typeof environmentId !== "string" || environmentId !== expected)
    return failure(
      `Another program answers at ${running.origin} instead of this machine's T3 Code. Restart T3 Code.`,
    );
  if (protocol !== ORCHESTRATION_PROTOCOL_VERSION)
    return failure(
      Number(protocol) < ORCHESTRATION_PROTOCOL_VERSION
        ? "T3 Code on this machine is too old for this client. Update T3 Code."
        : "T3 Code on this machine is newer than this client. Update the terminal client.",
    );
  return { ...running, home, environmentId };
}

/** The command the running server was started with, so it matches the server's version and database. */
function fromProcess(pid: number): OwnerCommand | null {
  try {
    const file = NodeFS.readlinkSync(`/proc/${pid}/exe`).replace(/ \(deleted\)$/u, "");
    const args = NodeFS.readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0");
    // A standalone build is the command itself. Otherwise Node or Electron runs a script.
    if (/^t3(?:\.exe)?$/u.test(NodePath.basename(file))) return { file, args: [] };
    const script = args.findIndex((arg) => /(?:^|[\\/])bin\.[cm]?[jt]s$/u.test(arg));
    if (script < 1) return null;
    const cwd = NodeFS.readlinkSync(`/proc/${pid}/cwd`);
    const electron = NodeFS.readFileSync(`/proc/${pid}/environ`, "utf8")
      .split("\0")
      .includes("ELECTRON_RUN_AS_NODE=1");
    return {
      file,
      args: [NodePath.resolve(cwd, args[script]!)],
      ...(electron ? { env: { ELECTRON_RUN_AS_NODE: "1" } } : {}),
    };
  } catch {
    return null;
  }
}

export function ownerCommands(server: LocalServer): ReadonlyArray<OwnerCommand> {
  const { home, pid, version } = server;
  const running = fromProcess(pid);
  const installed = [
    ...(version === null ? [] : [NodePath.join(home, "runtime", "versions", version, "t3")]),
    // Written by the desktop app.
    NodePath.join(home, "bin", "t3"),
    ...(process.env.PATH ?? "")
      .split(NodePath.delimiter)
      .filter((folder) => NodePath.isAbsolute(folder))
      .map((folder) => NodePath.join(folder, "t3")),
  ].filter((file) => NodeFS.existsSync(file));
  return [
    ...(running === null ? [] : [running]),
    ...[...new Set(installed)].map((file) => ({ file, args: [] })),
  ];
}

const run = (command: OwnerCommand, args: ReadonlyArray<string>) =>
  new Promise<string | null>((resolve) => {
    // Settings meant for another server must not redirect the command.
    const inherited = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !name.startsWith("T3CODE_") && !name.startsWith("ELECTRON_"),
      ),
    );
    NodeChildProcess.execFile(
      command.file,
      [...command.args, ...args],
      {
        env: { ...inherited, ...command.env },
        timeout: COMMAND_TIMEOUT_MS,
        windowsHide: true,
        cwd: NodeOS.homedir(),
      },
      (error, stdout) => resolve(error ? null : stdout),
    );
  });

/** A one-time code valid for five minutes. It stays in memory and is spent at once. */
export async function issuePairingCode(
  server: LocalServer,
): Promise<{ readonly ok: true; readonly code: string } | Failure> {
  const commands = ownerCommands(server);
  for (const command of commands) {
    const output = await run(command, [
      "auth",
      "pairing",
      "create",
      "--base-dir",
      server.home,
      ...SCOPES.flatMap((scope) => ["--scope", scope]),
      "--ttl",
      "5m",
      "--label",
      "T3 Code terminal",
      "--json",
    ]);
    const { credential } = parse(output);
    if (typeof credential === "string" && credential !== "") return { ok: true, code: credential };
  }
  return failure(
    commands.length === 0
      ? "The `t3` command of this machine's T3 Code was not found. Open T3 Code once, then try again."
      : "T3 Code did not issue access to this client. Restart T3 Code, then try again.",
  );
}
